'use strict';

/**
 * A stand-in model for the demo and tests. It answers the review prompt
 * with valid JSON built from the facts, the way a well-behaved model would.
 * Options let tests make it misbehave (invent a number, refuse, break JSON).
 */

function createFakeLlm({ mode = 'good' } = {}) {
  const calls = [];
  return {
    calls,
    async message(params, ctx) {
      calls.push({ params, ctx });
      if (mode === 'throw-budget') throw Object.assign(new Error('budget'), { code: 'resource-exhausted' });
      if (mode === 'refuse') return { text: '{"refusal":"not enough context"}', usage: {} };
      if (mode === 'garbage') return { text: 'Sure! Here is my analysis...', usage: {} };

      const { facts } = JSON.parse(params.messages[0].content);
      const items = facts.map((f, i) => {
        const n = f.numbers;
        const line =
          f.rule === 'cpi-spike'
            ? `CPI rose ${n.changePct}% to ${n.cpi}. Check new creatives before changing bids.`
            : f.direction === 'down'
              ? `ROAS ${n.roas} is ${n.gapPct}% under goal ${n.goalRoas}. Pull back until it recovers.`
              : `ROAS ${n.roas} is ${n.gapPct}% over goal ${n.goalRoas}. Room to scale.`;
        const lever = f.levers.includes('budget') ? 'budget' : f.levers[0] || null;
        return {
          id: f.id,
          rank: f.direction === 'down' ? i + 1 : i + 10,
          line: mode === 'invent' && i === 0 ? `${line} Expect about 37% more installs.` : line,
          lever,
          direction: f.direction,
        };
      });
      return { text: JSON.stringify({ items }), usage: { input_tokens: 500, output_tokens: 200 } };
    },
  };
}

module.exports = { createFakeLlm };
