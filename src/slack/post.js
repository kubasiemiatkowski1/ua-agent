'use strict';

/**
 * The daily post: one parent message, then one thread reply per game.
 * Each item says what moved, what to do and when to look again.
 * Items with a proposal get Apply and Skip; the rest explain why there is no
 * button (flag-only network, lever waiting to read, thin sample, AI fallback).
 * A test or dry post says so at the top, so nobody mistakes it for live.
 */

const LEVER_LABEL = { budget: 'daily budget', roasTarget: 'ROAS target' };
const LEVEL_LABEL = { 1: 'Flag', 2: 'Proposal', 3: 'Applied, telling you', 4: 'Applied' };

function fmt(lever, v) {
  return lever === 'budget' ? `$${v}` : `${v}`;
}

function itemBlocks(item) {
  const head = `*${LEVEL_LABEL[item.level]}* · ${item.flag.campaign} · day ${item.flag.dayN}`;
  const lines = [head, item.line];
  if (item.proposal) {
    const s = item.proposal.step;
    lines.push(`Proposed: ${LEVER_LABEL[s.lever]} ${fmt(s.lever, s.from)} -> ${fmt(s.lever, s.to)} (${s.reason}). Look again in ${item.lookAgainDays} days.`);
  } else if (item.noButton) {
    lines.push(`_No button: ${item.noButton}_`);
  }
  const blocks = [{ type: 'section', block_id: item.flag.key, text: { type: 'mrkdwn', text: lines.join('\n') } }];
  if (item.proposal && item.level === 2) {
    blocks.push({
      type: 'actions',
      block_id: `act:${item.proposal.id}`,
      elements: [
        { type: 'button', style: 'primary', action_id: 'ua_apply', text: { type: 'plain_text', text: 'Apply' }, value: item.proposal.id },
        { type: 'button', action_id: 'ua_skip', text: { type: 'plain_text', text: 'Skip' }, value: item.proposal.id },
      ],
    });
  }
  return blocks;
}

function buildDailyPost({ day, results, test }) {
  const total = results.reduce((n, r) => n + r.items.length, 0);
  const proposals = results.reduce((n, r) => n + r.items.filter((i) => i.proposal).length, 0);
  const parent = {
    text: `${test ? '[TEST] ' : ''}UA check for ${day}: ${total} item(s), ${proposals} proposal(s)`,
    blocks: [{ type: 'header', text: { type: 'plain_text', text: `${test ? '[TEST] ' : ''}UA check · ${day}` } }],
  };
  const thread = results.map((r) => {
    const blocks = [{ type: 'header', text: { type: 'plain_text', text: r.game } }];
    if (r.note) blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: r.note }] });
    for (const item of r.items) blocks.push(...itemBlocks(item));
    if (r.holds.length) {
      blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `On hold: ${r.holds.map((h) => `${h.campaign} (${h.reason})`).join('; ')}` }] });
    }
    if (!r.items.length && !r.holds.length) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: 'Nothing needs attention.' } });
    return { text: `${r.game}: ${r.items.length} item(s)`, blocks };
  });
  return { parent, thread };
}

/** Plain-text rendering for logs, the demo and the MCP server. */
function toText(post) {
  const out = [post.parent.text];
  for (const msg of post.thread) {
    for (const b of msg.blocks) {
      if (b.type === 'header') out.push('', `== ${b.text.text}`);
      else if (b.type === 'section') out.push(b.text.text.replace(/\*/g, ''));
      else if (b.type === 'context') out.push(b.elements.map((e) => e.text).join(' '));
      else if (b.type === 'actions') out.push(`[${b.elements.map((e) => e.text.text).join('] [')}]`);
    }
  }
  return out.join('\n');
}

module.exports = { buildDailyPost, toText };
