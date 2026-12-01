'use strict';

/**
 * The AI step. The model gets the rule flags as facts and returns, per flag:
 * a rank, one plain-language line, and which lever to pull in which direction.
 *
 * It never decides what counts as a problem (the rules did) and never decides
 * how far a lever moves (the step table does). Its answer is untrusted input:
 *   - it must parse and match the expected shape, or the whole answer is dropped
 *   - every number in a line must exist in the facts it was given
 *   - the lever must be one this network allows, the direction must match the rule
 *   - a refusal, a cut-off answer or a blocked call falls back to rule-only
 *     lines with no buttons, and the post says why. Never a guess.
 */

const { NETWORKS } = require('../config');

const SYSTEM = [
  'You review paid user acquisition alerts for a marketing team.',
  'For each fact, write one short plain line: what moved and what to do.',
  'Use only numbers that appear in the facts. Do not invent numbers.',
  'Pick a lever from the fact\'s "levers" list (or null) and a direction ("up" or "down").',
  'Answer with JSON only: {"items":[{"id","rank","line","lever","direction"}]} or {"refusal":"<reason>"}.',
].join('\n');

function buildFacts(flags) {
  return flags.map((f) => ({
    id: f.key,
    game: f.game,
    network: f.network,
    campaign: f.campaign,
    rule: f.ruleId,
    day: f.dayN,
    direction: f.direction,
    numbers: f.facts,
    levers: f.context ? [] : Object.keys(NETWORKS[f.network]?.levers || {}).filter((l) => f.levers?.[l] != null),
  }));
}

function parse(text) {
  try {
    const json = JSON.parse(String(text).trim().replace(/^```(json)?|```$/g, ''));
    return json && typeof json === 'object' ? json : null;
  } catch {
    return null;
  }
}

/** Every number in the line must be one of the fact's numbers (allowing rounding and % form). */
function numbersGrounded(line, fact) {
  const allowed = [...Object.values(fact.numbers), fact.day].filter((n) => typeof n === 'number');
  const tokens = String(line).match(/\d+(?:[.,]\d+)?/g) || [];
  return tokens.every((tok) => {
    const v = Number(tok.replace(',', '.'));
    return allowed.some((a) => {
      const tol = Math.max(0.006 * Math.abs(a), 0.005);
      return Math.abs(v - a) <= tol || Math.abs(v - a * 100) <= 0.6;
    });
  });
}

function checkItem(item, factsById) {
  const fact = factsById.get(item && item.id);
  if (!fact) return 'unknown id';
  if (typeof item.line !== 'string' || !item.line.trim()) return 'no line';
  if (item.line.length > 280) return 'line too long';
  if (!numbersGrounded(item.line, fact)) return 'number not in the facts';
  if (item.lever != null && !fact.levers.includes(item.lever)) return `lever ${item.lever} not allowed`;
  if (item.lever != null && item.direction !== fact.direction) return 'direction does not match the rule';
  return null;
}

function ruleLine(flag) {
  const n = flag.facts;
  if (flag.ruleId === 'cpi-spike') return `CPI ${n.cpi} vs ${n.priorCpi} the week before.`;
  return `ROAS ${n.roas} vs goal ${n.goalRoas}.`;
}

function fallback(flags, reason) {
  return {
    items: flags.map((f, i) => ({ id: f.key, rank: i + 1, line: ruleLine(f), lever: null, direction: f.direction })),
    dropped: [],
    note: `No suggested actions today: ${reason}`,
    usedAi: false,
  };
}

async function review({ flags, llm, settings }) {
  if (!flags.length) return { items: [], dropped: [], note: null, usedAi: false };
  if (!settings.reviewEnabled) return fallback(flags, 'AI review is switched off');

  const facts = buildFacts(flags);
  let answer;
  try {
    answer = await llm.message(
      { model: settings.model, max_tokens: 2000, system: SYSTEM, messages: [{ role: 'user', content: JSON.stringify({ facts }) }] },
      { source: 'ua-agent-review' },
    );
  } catch (e) {
    return fallback(flags, e.code === 'resource-exhausted' ? 'the AI budget is used up' : 'the AI review failed');
  }
  if (answer.stop_reason === 'max_tokens') return fallback(flags, 'the AI answer was cut off');

  const json = parse(answer.text);
  if (!json) return fallback(flags, 'the AI answer was not valid JSON');
  if (json.refusal) return fallback(flags, `the AI declined (${String(json.refusal).slice(0, 80)})`);
  if (!Array.isArray(json.items)) return fallback(flags, 'the AI answer did not match the schema');

  const factsById = new Map(facts.map((f) => [f.id, f]));
  const items = [];
  const dropped = [];
  for (const item of json.items) {
    const problem = checkItem(item, factsById);
    if (problem) dropped.push({ id: item && item.id, problem });
    else items.push({ id: item.id, rank: Number(item.rank) || 99, line: item.line.trim(), lever: item.lever ?? null, direction: item.direction ?? null });
  }
  // Flags the AI left out (or whose line was dropped) still show, with the rule's own line and no button.
  const seen = new Set(items.map((i) => i.id));
  for (const f of flags) if (!seen.has(f.key)) items.push({ id: f.key, rank: 99, line: ruleLine(f), lever: null, direction: f.direction });

  items.sort((a, b) => a.rank - b.rank);
  return { items, dropped, note: null, usedAi: true };
}

module.exports = { review, buildFacts, numbersGrounded, ruleLine, SYSTEM };
