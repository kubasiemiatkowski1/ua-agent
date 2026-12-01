'use strict';

/**
 * How far a lever moves is code, never the AI.
 *
 * Each network lever has a base step, a cap and a floor. A campaign far from
 * its goal gets a bigger step (halfway between base and cap), never past the
 * cap. A cut that would land under the floor stops at the floor; a campaign
 * already at the floor gets no button.
 *
 * Direction is about spend: 'down' = spend less or more carefully.
 * For a budget that means lower; for a ROAS target it means higher.
 */

const { NETWORKS } = require('../config');

const DECIMALS = { budget: 0, roasTarget: 3 };

function round(n, d) {
  return Math.round(n * 10 ** d) / 10 ** d;
}

function stepFor({ network, lever, direction, current, gap, gapBand, networks = NETWORKS }) {
  const spec = networks[network]?.levers?.[lever];
  if (!spec || current == null || !direction) return null;

  let pct = spec.base;
  let reason = 'base step';
  if (gap != null && gap >= gapBand) {
    pct = Math.min((spec.base + spec.cap) / 2, spec.cap);
    reason = 'far from goal: halfway to the cap';
  }

  const raise = lever === 'roasTarget' ? direction === 'down' : direction === 'up';
  let to = round(current * (1 + (raise ? pct : -pct)), DECIMALS[lever] ?? 2);

  if (!raise && to < spec.min) {
    if (current <= spec.min) return null;
    to = spec.min;
    reason += ', stopped at the floor';
  }
  if (to === current) return null;
  return { lever, from: current, to, pct: round(Math.abs(to / current - 1), 3), reason };
}

module.exports = { stepFor };
