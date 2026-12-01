'use strict';

/**
 * Fixed rules decide what counts as a problem. The AI never does: it only
 * explains and ranks what the rules found. Each rule is a pure function of one
 * campaign's metrics, so it can be replayed over history and tested.
 *
 * direction: 'down' = spend less or more carefully, 'up' = room to scale.
 * context rules add a note but never get a button.
 */

const { round } = require('./metrics');

const RULES = [
  {
    id: 'roas-below-goal',
    needsVolume: true,
    evaluate(m, cfg) {
      if (m.roas == null || !m.goalRoas) return null;
      const r = m.roas / m.goalRoas;
      if (r >= cfg.roas.below) return null;
      return { direction: 'down', gap: round(1 - r, 3), facts: { roas: m.roas, goalRoas: m.goalRoas, gapPct: Math.round((1 - r) * 100) } };
    },
  },
  {
    id: 'roas-above-goal',
    needsVolume: true,
    evaluate(m, cfg) {
      if (m.roas == null || !m.goalRoas) return null;
      const r = m.roas / m.goalRoas;
      if (r <= cfg.roas.above) return null;
      return { direction: 'up', gap: round(r - 1, 3), facts: { roas: m.roas, goalRoas: m.goalRoas, gapPct: Math.round((r - 1) * 100) } };
    },
  },
  {
    id: 'cpi-spike',
    context: true,
    evaluate(m, cfg) {
      if (!m.cpi || !m.priorCpi || m.cpi / m.priorCpi < cfg.cpiSpike) return null;
      return { facts: { cpi: m.cpi, priorCpi: m.priorCpi, changePct: Math.round((m.cpi / m.priorCpi - 1) * 100) } };
    },
  },
];

function evaluate(metrics, cfg, rules = RULES) {
  const flags = [];
  const holds = [];
  for (const m of metrics) {
    for (const rule of rules) {
      const hit = rule.evaluate(m, cfg);
      if (!hit) continue;
      if (rule.needsVolume && m.roasInstalls < cfg.minInstalls) {
        holds.push({ campaignId: m.id, campaign: m.campaign, ruleId: rule.id, reason: `thin sample (${m.roasInstalls} installs)` });
        continue;
      }
      flags.push({
        key: `${m.id}:${rule.id}`,
        campaignId: m.id,
        game: m.game,
        network: m.network,
        campaign: m.campaign,
        ruleId: rule.id,
        context: Boolean(rule.context),
        direction: hit.direction || null,
        gap: hit.gap ?? null,
        facts: { spend: m.spend, installs: m.installs, ...hit.facts },
        levers: m.levers,
      });
    }
  }
  return { flags, holds };
}

module.exports = { RULES, evaluate };
