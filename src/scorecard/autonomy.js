'use strict';

/**
 * The autonomy ladder, per network lever:
 *   1 Flag            the agent explains, a person changes it by hand
 *   2 Propose         a sized change, one click on Apply
 *   3 Apply and tell  the agent applies and posts what it did, with Undo
 *   4 Apply and log   the agent applies and logs it
 *
 * A lever gets the lower of two levels: the most a person has switched on for
 * it, and what its scorecard has earned. Some things never climb: pausing or
 * creating campaigns, and any network without a safe write path.
 */

const { NETWORKS } = require('../config');

const LEVELS = { 1: 'flag', 2: 'propose', 3: 'apply and tell', 4: 'apply and log' };
const NEVER_AUTOMATIC = new Set(['pause', 'create']);

function earnedLevel(stats, evidence) {
  if (!stats || stats.n < evidence.minOutcomes) return 2;
  const trusted = stats.winRate >= evidence.minWinRate && stats.worseRate <= evidence.maxWorseRate;
  if (!trusted) return 2;
  return stats.n >= evidence.minOutcomes * 3 ? 4 : 3;
}

function levelFor({ network, lever, action = 'adjust', settings, scorecard = {}, networks = NETWORKS }) {
  if (!lever || NEVER_AUTOMATIC.has(action)) return 1;
  if (!networks[network]?.levers?.[lever]) return 1;
  if (settings.apply.mode === 'off') return 1;
  const key = `${network}:${lever}`;
  const max = settings.autonomy[key] ?? 2;
  return Math.max(1, Math.min(max, earnedLevel(scorecard[key], settings.evidence)));
}

module.exports = { levelFor, LEVELS };
