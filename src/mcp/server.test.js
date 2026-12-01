'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { handle } = require('./server');

const call = (name, args = {}) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });

test('lists the agent tools', async () => {
  const r = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.deepEqual(r.result.tools.map((t) => t.name), ['ua_today', 'proposal_status', 'scorecard']);
});

test("ua_today answers per game, proposal_status reads the ledger", async () => {
  const a = await call('ua_today', { game: 'Game B' });
  assert.match(a.result.content[0].text, /^== Game B/);
  assert.doesNotMatch(a.result.content[0].text, /Game A/);
  const p = await call('proposal_status', { id: 'p1' });
  assert.match(p.result.content[0].text, /budget 400 -> 320\nopen/);
});

test('scorecard summarizes outcomes per lever', async () => {
  const r = await call('scorecard');
  assert.match(r.result.content[0].text, /net-a:budget: 9 improved, 3 neutral, 0 worse, 0 inconclusive \(win rate 0.75\)/);
});
