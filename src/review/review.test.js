'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { review, numbersGrounded } = require('./review');
const { stepFor } = require('./steps');
const { createFakeLlm } = require('../llm/fake');
const { settingsWith } = require('../config');

const settings = settingsWith();
const flag = (over = {}) => ({
  key: 'a1:roas-below-goal', campaignId: 'a1', game: 'Game A', network: 'net-a', campaign: 'Game A / US',
  ruleId: 'roas-below-goal', context: false, direction: 'down', gap: 0.38, dayN: 2,
  facts: { spend: 2800, installs: 930, roas: 0.0743, goalRoas: 0.12, gapPct: 38 },
  levers: { budget: 400, roasTarget: 0.12 }, ...over,
});

test('a good answer passes and is ranked', async () => {
  const r = await review({ flags: [flag()], llm: createFakeLlm(), settings });
  assert.equal(r.usedAi, true);
  assert.equal(r.items[0].lever, 'budget');
  assert.equal(r.dropped.length, 0);
});

test('a line with an invented number is dropped and the rule line is shown instead', async () => {
  const r = await review({ flags: [flag()], llm: createFakeLlm({ mode: 'invent' }), settings });
  assert.equal(r.dropped[0].problem, 'number not in the facts');
  assert.equal(r.items[0].lever, null); // no button without a grounded line
  assert.match(r.items[0].line, /ROAS 0.0743 vs goal 0.12/);
});

for (const [mode, why] of [['refuse', /declined/], ['garbage', /not valid JSON/], ['throw-budget', /budget is used up/]]) {
  test(`falls back to rule lines with no buttons when the model ${mode}s`, async () => {
    const r = await review({ flags: [flag()], llm: createFakeLlm({ mode }), settings });
    assert.equal(r.usedAi, false);
    assert.match(r.note, why);
    assert.ok(r.items.every((i) => i.lever === null));
  });
}

test('a lever the network does not have, or the wrong direction, is dropped', async () => {
  const llm = { message: async () => ({ text: JSON.stringify({ items: [
    { id: 'a1:roas-below-goal', rank: 1, line: 'ROAS 0.0743 under goal.', lever: 'bidCap', direction: 'down' },
  ] }) }) };
  const r = await review({ flags: [flag()], llm, settings });
  assert.match(r.dropped[0].problem, /not allowed/);

  const llm2 = { message: async () => ({ text: JSON.stringify({ items: [
    { id: 'a1:roas-below-goal', rank: 1, line: 'Scale it.', lever: 'budget', direction: 'up' },
  ] }) }) };
  const r2 = await review({ flags: [flag()], llm: llm2, settings });
  assert.match(r2.dropped[0].problem, /direction/);
});

test('numbersGrounded accepts rounding and percent forms only', () => {
  const fact = { numbers: { roas: 0.0743, goalRoas: 0.12, gapPct: 38 }, day: 2 };
  assert.equal(numbersGrounded('ROAS 0.074 vs 0.12, 38% under, day 2', fact), true);
  assert.equal(numbersGrounded('ROAS 7.43% of spend', fact), true);
  assert.equal(numbersGrounded('ROAS 0.09', fact), false);
});

test('step table: base, bigger when far from goal, capped, floored', () => {
  const base = stepFor({ network: 'net-a', lever: 'budget', direction: 'down', current: 400, gap: 0.1, gapBand: 0.25 });
  assert.deepEqual([base.to, base.reason], [360, 'base step']);

  const far = stepFor({ network: 'net-a', lever: 'budget', direction: 'down', current: 400, gap: 0.4, gapBand: 0.25 });
  assert.equal(far.to, 320); // halfway between 10% and the 30% cap

  const target = stepFor({ network: 'net-a', lever: 'roasTarget', direction: 'down', current: 0.12, gap: 0.1, gapBand: 0.25 });
  assert.equal(target.to, 0.126); // spending less carefully = a higher ROAS target

  const floor = stepFor({ network: 'net-a', lever: 'budget', direction: 'down', current: 52, gap: 0.5, gapBand: 0.25 });
  assert.equal(floor.to, 50);
  assert.equal(stepFor({ network: 'net-a', lever: 'budget', direction: 'down', current: 50, gap: 0.5, gapBand: 0.25 }), null);
  assert.equal(stepFor({ network: 'net-c', lever: 'budget', direction: 'down', current: 300, gap: 0.5, gapBand: 0.25 }), null);
});
