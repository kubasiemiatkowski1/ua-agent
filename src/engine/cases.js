'use strict';

/**
 * Case memory across days, so the agent does not nag:
 *   - a flag seen on consecutive runs is one case: "Day 3", not a new alert
 *   - a case a person skipped stays quiet for a while
 *   - a lever the agent changed recently gets no new button until it has read
 *
 * Pure: takes the history, returns what to show plus the updated case map.
 */

const { diffDays } = require('../dates');

const STREAK_GAP_DAYS = 3; // a weekend does not break a streak

function applyCases(flags, history, { today, skipQuietDays, leverWaitDays }) {
  const prev = history.cases || {};
  const cases = { ...prev };
  const active = [];
  const quiet = [];

  for (const flag of flags) {
    const old = prev[flag.key];
    if (old && old.skippedAt && diffDays(today, old.skippedAt) < skipQuietDays) {
      quiet.push({ key: flag.key, reason: `skipped ${old.skippedAt}` });
      cases[flag.key] = { ...old, lastSeen: today };
      continue;
    }
    const continues = old && diffDays(today, old.lastSeen) <= STREAK_GAP_DAYS;
    const firstSeen = continues ? old.firstSeen : today;
    cases[flag.key] = { firstSeen, lastSeen: today, skippedAt: null };

    const blockedLevers = {};
    for (const c of history.changes || []) {
      if (c.campaignId !== flag.campaignId) continue;
      const age = diffDays(today, c.at.slice(0, 10));
      if (age < leverWaitDays) blockedLevers[c.lever] = `changed ${age === 0 ? 'today' : `${age} day(s) ago`}, waiting for it to read`;
    }
    active.push({ ...flag, dayN: diffDays(today, firstSeen) + 1, blockedLevers });
  }
  return { active, quiet, cases };
}

module.exports = { applyCases };
