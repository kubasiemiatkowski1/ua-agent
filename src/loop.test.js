'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runDaily } = require('./loop');
const { createDemoSource } = require('./data/demo');
const { createFakeLlm } = require('./llm/fake');
const { MemoryLedger } = require('./apply/ledger');
const { settingsWith } = require('./config');
const { toText } = require('./slack/post');
const { scoreOutcome, summarize } = require('./scorecard/scorecard');
const { levelFor } = require('./scorecard/autonomy');

const DAY = '2026-03-20';
const source = createDemoSource();
const games = source.games();
const now = () => new Date(`${DAY}T09:30:00Z`);

test('daily run on demo data: proposals, flags, holds and a TEST post', async () => {
  const ledger = new MemoryLedger();
  const out = await runDaily({ day: DAY, games, source, llm: createFakeLlm(), ledger, settings: settingsWith(), now });

  const all = out.results.flatMap((r) => r.items);
  const byCampaign = Object.fromEntries(all.map((i) => [i.flag.campaignId, i]));
  assert.equal(byCampaign.a1.proposal.step.to, 320);         // far under goal: bigger cut
  assert.equal(byCampaign.a2.proposal.step.to, 360);         // 50% over goal: bigger raise, under the cap
  assert.match(byCampaign.b2.noButton, /no safe write path/); // flag only
  assert.equal(byCampaign.b1.noButton, 'context only');
  assert.equal(out.results[0].holds[0].campaignId, 'a3');
  assert.equal((await ledger.list()).length, 2);

  const text = toText(out.post);
  assert.match(text, /^\[TEST\] UA check for 2026-03-20/);
  assert.match(text, /\[Apply\] \[Skip\]/);
});

test('dry run writes nothing; a switched-off agent does not run', async () => {
  const ledger = new MemoryLedger();
  await runDaily({ day: DAY, games, source, llm: createFakeLlm(), ledger, settings: settingsWith(), dry: true, now });
  assert.equal((await ledger.list()).length, 0);
  const off = await runDaily({ day: DAY, games, source, llm: createFakeLlm(), ledger, settings: settingsWith({ enabled: false }) });
  assert.equal(off.skipped, 'agent switched off');
});

test('when the AI is unavailable the post still goes out, with no buttons', async () => {
  const ledger = new MemoryLedger();
  const out = await runDaily({ day: DAY, games, source, llm: createFakeLlm({ mode: 'throw-budget' }), ledger, settings: settingsWith(), now });
  assert.equal((await ledger.list()).length, 0);
  assert.match(out.results[0].note, /AI budget is used up/);
  assert.doesNotMatch(toText(out.post), /\[Apply\]/);
});

test('scorecard verdicts and the autonomy ladder', () => {
  const m = (roas, spend, inst = 200) => ({ roas, goalRoas: 0.1, spend, roasInstalls: inst });
  assert.equal(scoreOutcome({ direction: 'down', before: m(0.07, 1000), after: m(0.09, 800), minInstalls: 30 }).verdict, 'improved');
  assert.equal(scoreOutcome({ direction: 'down', before: m(0.07, 1000), after: m(0.06, 800), minInstalls: 30 }).verdict, 'worse');
  assert.equal(scoreOutcome({ direction: 'up', before: m(0.14, 1000), after: m(0.11, 1300), minInstalls: 30 }).verdict, 'improved');
  assert.equal(scoreOutcome({ direction: 'up', before: m(0.14, 1000), after: m(0.11, 1300, 5), minInstalls: 30 }).verdict, 'inconclusive');

  const outcomes = Array.from({ length: 12 }, (_, i) => ({ network: 'net-a', lever: 'budget', verdict: i < 9 ? 'improved' : 'neutral' }));
  const scorecard = summarize(outcomes);
  assert.equal(scorecard['net-a:budget'].winRate, 0.75);

  const s = (autonomy) => settingsWith({ apply: { mode: 'live' }, autonomy });
  assert.equal(levelFor({ network: 'net-a', lever: 'budget', settings: s({}), scorecard }), 2);            // default max is 2
  assert.equal(levelFor({ network: 'net-a', lever: 'budget', settings: s({ 'net-a:budget': 3 }), scorecard }), 3); // switched on and earned
  assert.equal(levelFor({ network: 'net-a', lever: 'budget', settings: s({ 'net-a:budget': 3 }), scorecard: {} }), 2); // switched on, not earned
  assert.equal(levelFor({ network: 'net-a', lever: 'budget', action: 'pause', settings: s({ 'net-a:budget': 4 }), scorecard }), 1);
  assert.equal(levelFor({ network: 'net-c', lever: 'budget', settings: s({}), scorecard }), 1);
});

test('a lever with earned level 3 is applied by the agent and announced', async () => {
  const ledger = new MemoryLedger();
  const scorecard = { 'net-a:budget': { n: 12, winRate: 0.75, worseRate: 0, improved: 9 } };
  const settings = settingsWith({ apply: { mode: 'live' }, autonomy: { 'net-a:budget': 3 } });
  const applied = [];
  const out = await runDaily({
    day: DAY, games: ['Game A'], source, llm: createFakeLlm(), ledger, settings, scorecard, now,
    autoApply: async (p) => { applied.push(p.id); return { result: 'applied' }; },
  });
  const a1 = out.results[0].items.find((i) => i.flag.campaignId === 'a1');
  assert.equal(a1.level, 3);
  assert.deepEqual(applied, [a1.proposal.id]);
  assert.match(toText(out.post), /Applied, telling you/);
});
