'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { MemoryLedger } = require('./ledger');
const { createWorker } = require('./worker');
const { createInteractionHandler } = require('../slack/interactions');
const { sign } = require('../slack/verify');
const { settingsWith } = require('../config');

const T0 = Date.parse('2026-03-20T09:30:00Z');

function fakeNetwork(values, { dropWrites = false } = {}) {
  const state = { ...values };
  return {
    state,
    adapter: {
      read: async (id, lever) => state[`${id}:${lever}`],
      write: async (id, lever, v) => { if (!dropWrites) state[`${id}:${lever}`] = v; },
    },
  };
}

async function setup({ mode = 'live', live = { 'net-a': true }, values = { 'a1:budget': 400 }, dropWrites, clock = T0 } = {}) {
  const ledger = new MemoryLedger();
  const net = fakeNetwork(values, { dropWrites });
  const log = [];
  const alerts = [];
  let t = clock;
  const settings = settingsWith({ expiryHours: 24, apply: { mode, live, approvers: ['U_OK'] } });
  const worker = createWorker({
    ledger,
    adapters: { 'net-a': net.adapter },
    getSettings: async () => settings,
    changelog: async (e) => log.push(e),
    alert: async (a) => alerts.push(a),
    now: () => new Date(t),
  });
  const p = await ledger.create({
    campaignId: 'a1', campaign: 'Game A / US', network: 'net-a', createdAt: new Date(T0).toISOString(),
    step: { lever: 'budget', from: 400, to: 320 },
  }, new Date(T0).toISOString());
  return { ledger, net, worker, p, log, alerts, setNow: (ms) => { t = ms; } };
}

const click = (p, over = {}) => ({ id: 'k1', action: 'apply', proposalId: p.id, user: 'U_OK', ...over });

test('apply writes, reads back, logs, and a second click does nothing', async () => {
  const { worker, p, net, ledger, log } = await setup();
  assert.equal((await worker.process(click(p))).result, 'applied');
  assert.equal(net.state['a1:budget'], 320);
  assert.equal(log[0].to, 320);
  assert.deepEqual((await ledger.get(p.id)).history.map((h) => h.status), ['open', 'applied']);
  assert.equal((await worker.process(click(p, { id: 'k2' }))).result, 'refused');
});

test('two clicks at the same moment: only one wins the claim', async () => {
  const { worker, p, net } = await setup();
  const results = await Promise.all([worker.process(click(p, { id: 'k1' })), worker.process(click(p, { id: 'k2' }))]);
  assert.deepEqual(results.map((r) => r.result).sort(), ['applied', 'duplicate']);
  assert.equal(net.state['a1:budget'], 320);
});

test('refuses non-approvers, stale values and old buttons', async () => {
  let s = await setup();
  assert.equal((await s.worker.process(click(s.p, { user: 'U_RANDOM' }))).reason, 'not an approver');

  s = await setup({ values: { 'a1:budget': 450 } });
  assert.equal((await s.worker.process(click(s.p))).result, 'stale');
  assert.equal(s.net.state['a1:budget'], 450);

  s = await setup();
  s.setNow(T0 + 25 * 3600e3);
  assert.equal((await s.worker.process(click(s.p))).result, 'expired');
});

test('dry mode runs every check and writes nothing; the button still works later', async () => {
  const { worker, p, net, ledger } = await setup({ mode: 'dry' });
  const r = await worker.process(click(p));
  assert.equal(r.result, 'dry-ok');
  assert.equal(net.state['a1:budget'], 400);
  assert.equal((await ledger.get(p.id)).status, 'open');
});

test('a write that does not land becomes "check" with an alert', async () => {
  const { worker, p, alerts } = await setup({ dropWrites: true });
  assert.equal((await worker.process(click(p))).result, 'check');
  assert.match(alerts[0].message, /did not land/);
});

test('undo restores only if nobody changed it since', async () => {
  let s = await setup();
  await s.worker.process(click(s.p));
  assert.equal((await s.worker.process(click(s.p, { id: 'u1', action: 'undo' }))).result, 'undone');
  assert.equal(s.net.state['a1:budget'], 400);

  s = await setup();
  await s.worker.process(click(s.p));
  s.net.state['a1:budget'] = 280;
  assert.equal((await s.worker.process(click(s.p, { id: 'u1', action: 'undo' }))).result, 'stale');
  assert.equal(s.net.state['a1:budget'], 280);
});

test('Slack endpoint: verifies the signature, queues the click, answers at once', async () => {
  const queue = [];
  const secret = 'test-secret';
  const handle = createInteractionHandler({ secret, queue: { push: async (c) => queue.push(c) }, now: () => T0, newId: () => 'k9' });
  const payload = { user: { id: 'U_OK' }, actions: [{ action_id: 'ua_apply', value: 'p1', block_id: 'act:p1' }] };
  const rawBody = `payload=${encodeURIComponent(JSON.stringify(payload))}`;
  const ts = String(T0 / 1000);

  const bad = await handle({ headers: { 'x-slack-request-timestamp': ts, 'x-slack-signature': 'v0=nope' }, rawBody });
  assert.equal(bad.status, 401);
  assert.equal(queue.length, 0);

  const good = await handle({ headers: { 'x-slack-request-timestamp': ts, 'x-slack-signature': sign(secret, ts, rawBody) }, rawBody });
  assert.equal(good.status, 200);
  assert.equal(good.body.text, 'Applying...');
  assert.deepEqual([queue[0].action, queue[0].proposalId, queue[0].user], ['apply', 'p1', 'U_OK']);

  const old = String(T0 / 1000 - 600);
  const replay = await handle({ headers: { 'x-slack-request-timestamp': old, 'x-slack-signature': sign(secret, old, rawBody) }, rawBody });
  assert.equal(replay.status, 401);
});
