#!/usr/bin/env node
'use strict';

/**
 * End to end on demo data:
 *   1. the daily run builds the Slack post
 *   2. a signed Slack click on Apply goes through the endpoint and the queue
 *   3. the worker applies it to a fake network, then a second click is refused
 *   4. Undo puts the old value back
 */

const { runDaily } = require('../src/loop');
const { createDemoSource } = require('../src/data/demo');
const { createFakeLlm } = require('../src/llm/fake');
const { MemoryLedger } = require('../src/apply/ledger');
const { createWorker } = require('../src/apply/worker');
const { createInteractionHandler } = require('../src/slack/interactions');
const { sign } = require('../src/slack/verify');
const { settingsWith } = require('../src/config');
const { toText } = require('../src/slack/post');

const DAY = '2026-03-20';
const NOW = Date.parse(`${DAY}T09:30:00Z`);
const SECRET = 'demo-signing-secret';

async function main() {
  const source = createDemoSource();
  const ledger = new MemoryLedger();
  const settings = settingsWith({ apply: { mode: 'live', live: { 'net-a': true }, approvers: ['U_LEAD'] } });

  const run = await runDaily({ day: DAY, games: source.games(), source, llm: createFakeLlm(), ledger, settings, now: () => new Date(NOW) });
  console.log(toText(run.post));

  const network = { 'a1:budget': 400 };
  const changes = [];
  const worker = createWorker({
    ledger,
    adapters: {
      'net-a': {
        read: async (id, lever) => network[`${id}:${lever}`],
        write: async (id, lever, v) => { network[`${id}:${lever}`] = v; },
      },
    },
    getSettings: async () => settings,
    changelog: async (e) => changes.push(e),
    now: () => new Date(NOW + 60e3),
  });

  const queue = [];
  const endpoint = createInteractionHandler({ secret: SECRET, queue: { push: async (c) => queue.push(c) }, now: () => NOW + 60e3 });
  const [proposal] = await ledger.list((p) => p.campaignId === 'a1');

  async function click(actionId, user) {
    const payload = { user: { id: user }, actions: [{ action_id: actionId, value: proposal.id, block_id: `act:${proposal.id}` }] };
    const rawBody = `payload=${encodeURIComponent(JSON.stringify(payload))}`;
    const ts = String(Math.floor((NOW + 60e3) / 1000));
    const res = await endpoint({ headers: { 'x-slack-request-timestamp': ts, 'x-slack-signature': sign(SECRET, ts, rawBody) }, rawBody });
    const result = await worker.process(queue.shift());
    console.log(`\n${user} clicks ${actionId.replace('ua_', '')}: Slack sees "${res.body.text}" at once, worker says ${JSON.stringify(result)}`);
    console.log(`  network now: daily budget $${network['a1:budget']}`);
  }

  console.log('\n--- Clicks on the Game A / US proposal (net-a is live in this demo)');
  await click('ua_apply', 'U_LEAD');
  await click('ua_apply', 'U_LEAD');
  await click('ua_apply', 'U_SOMEONE');
  await click('ua_undo', 'U_LEAD');

  const p = await ledger.get(proposal.id);
  console.log(`\nLedger ${p.id}: ${p.history.map((h) => `${h.status} (${h.by})`).join(' -> ')}`);
  console.log(`Change log: ${changes.map((c) => `${c.lever} ${c.from} -> ${c.to}${c.undo ? ' (undo)' : ''}`).join(', ')}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
