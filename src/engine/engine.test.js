'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDemoSource } = require('../data/demo');
const { summarize } = require('./metrics');
const { evaluate } = require('./rules');
const { applyCases } = require('./cases');
const { settingsWith } = require('../config');

const cfg = settingsWith();
const DAY = '2026-03-20';

async function metricsFor(game) {
  const rows = await createDemoSource().rows({ game, from: '2026-03-01', to: DAY });
  return summarize(rows, { endDay: DAY, windowDays: cfg.windowDays, maturityDays: cfg.maturityDays });
}

test('ratios come from summed parts, not averaged daily ratios', () => {
  const rows = [
    { day: '2026-03-01', campaignId: 'x', spend: 1000, installs: 100, revenue: 100, goalRoas: 0.1, budget: 1 },
    { day: '2026-03-02', campaignId: 'x', spend: 10, installs: 1, revenue: 10, goalRoas: 0.1, budget: 1 },
  ];
  const [m] = summarize(rows, { endDay: '2026-03-02', windowDays: 2, maturityDays: 0 });
  assert.equal(m.roas, 0.1089); // 110 / 1010, not the average of 0.1 and 1.0
});

test('demo data: each campaign tells its story', async () => {
  const { flags, holds } = evaluate(await metricsFor('Game A'), cfg);
  const ids = flags.map((f) => f.key).sort();
  assert.deepEqual(ids, ['a1:roas-below-goal', 'a2:roas-above-goal']);
  assert.equal(holds[0].campaignId, 'a3');

  const b = evaluate(await metricsFor('Game B'), cfg);
  assert.deepEqual(b.flags.map((f) => f.key).sort(), ['b1:cpi-spike', 'b2:roas-below-goal']);
  assert.equal(b.flags.find((f) => f.ruleId === 'cpi-spike').context, true);
});

test('cases: streaks count days, skips stay quiet, recent changes block a lever', async () => {
  const { flags } = evaluate(await metricsFor('Game A'), cfg);
  const opts = { today: DAY, skipQuietDays: 5, leverWaitDays: 3 };
  const history = {
    cases: {
      'a1:roas-below-goal': { firstSeen: '2026-03-18', lastSeen: '2026-03-19' },
      'a2:roas-above-goal': { firstSeen: '2026-03-17', lastSeen: '2026-03-19', skippedAt: '2026-03-18' },
    },
    changes: [{ campaignId: 'a1', lever: 'budget', at: '2026-03-19T10:00:00Z' }],
  };
  const { active, quiet } = applyCases(flags, history, opts);
  assert.equal(active.length, 1);
  assert.equal(active[0].dayN, 3);
  assert.match(active[0].blockedLevers.budget, /1 day/);
  assert.equal(quiet[0].key, 'a2:roas-above-goal');
});
