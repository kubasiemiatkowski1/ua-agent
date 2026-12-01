'use strict';

/**
 * Did the change work? After a lever has had time to read, compare the
 * campaign's distance from its goal before and after the change.
 *
 *   'down' moves (pull back) win when the ROAS gap to goal closes.
 *   'up' moves (scale) win when spend grew and ROAS stayed near goal.
 *   Thin samples are "inconclusive", never a win or a loss.
 *
 * The per-lever summary is the evidence the autonomy ladder reads: a lever
 * only earns more autonomy from its own track record.
 */

const MARGIN = 0.05; // a move must beat noise by this much (placeholder)

function scoreOutcome({ direction, before, after, minInstalls }) {
  if (!before || !after || after.roasInstalls < minInstalls || before.roasInstalls < minInstalls) {
    return { verdict: 'inconclusive', reason: 'thin sample' };
  }
  const gapBefore = before.roas / before.goalRoas - 1;
  const gapAfter = after.roas / after.goalRoas - 1;

  if (direction === 'down') {
    if (gapAfter >= gapBefore + MARGIN) return { verdict: 'improved', reason: `gap to goal ${pct(gapBefore)} -> ${pct(gapAfter)}` };
    if (gapAfter <= gapBefore - MARGIN) return { verdict: 'worse', reason: `gap to goal ${pct(gapBefore)} -> ${pct(gapAfter)}` };
    return { verdict: 'neutral', reason: 'no clear change' };
  }
  const grew = after.spend >= before.spend * (1 + MARGIN);
  if (grew && gapAfter >= -MARGIN) return { verdict: 'improved', reason: `spend up, ROAS ${pct(gapAfter)} vs goal` };
  if (gapAfter < -MARGIN * 2) return { verdict: 'worse', reason: `ROAS fell to ${pct(gapAfter)} vs goal` };
  return { verdict: 'neutral', reason: 'no clear change' };
}

function pct(x) {
  return `${x >= 0 ? '+' : ''}${Math.round(x * 100)}%`;
}

function summarize(scored) {
  const by = {};
  for (const s of scored) {
    const key = `${s.network}:${s.lever}`;
    const b = (by[key] ||= { n: 0, improved: 0, neutral: 0, worse: 0, inconclusive: 0 });
    b[s.verdict] += 1;
    if (s.verdict !== 'inconclusive') b.n += 1;
  }
  for (const b of Object.values(by)) {
    b.winRate = b.n ? Math.round((b.improved / b.n) * 100) / 100 : null;
    b.worseRate = b.n ? Math.round((b.worse / b.n) * 100) / 100 : null;
  }
  return by;
}

module.exports = { scoreOutcome, summarize };
