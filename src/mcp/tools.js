'use strict';

/**
 * Read-only tools that let an AI assistant (for example one people talk to in
 * Slack) answer questions from the agent's own state: today's check, where a
 * proposal stands, and how each lever's changes have worked out.
 * Demo data here; production reads the same ledger and run records.
 */

const { runDaily } = require('../loop');
const { createDemoSource } = require('../data/demo');
const { createFakeLlm } = require('../llm/fake');
const { MemoryLedger } = require('../apply/ledger');
const { settingsWith } = require('../config');
const { toText } = require('../slack/post');
const { summarize } = require('../scorecard/scorecard');

const DEMO_DAY = '2026-03-20';
const ledger = new MemoryLedger();
let ran = null;

async function today() {
  if (!ran) {
    const source = createDemoSource();
    ran = await runDaily({ day: DEMO_DAY, games: source.games(), source, llm: createFakeLlm(), ledger, settings: settingsWith() });
  }
  return ran;
}

const DEMO_OUTCOMES = [
  ...Array.from({ length: 9 }, () => ({ network: 'net-a', lever: 'budget', verdict: 'improved' })),
  ...Array.from({ length: 3 }, () => ({ network: 'net-a', lever: 'budget', verdict: 'neutral' })),
  { network: 'net-b', lever: 'budget', verdict: 'improved' },
  { network: 'net-b', lever: 'budget', verdict: 'worse' },
  { network: 'net-b', lever: 'budget', verdict: 'inconclusive' },
];

const TOOLS = [
  {
    name: 'ua_today',
    description: "Today's UA check: what needs attention per game, proposed changes, holds and why.",
    inputSchema: { type: 'object', properties: { game: { type: 'string', description: 'Optional game name' } } },
    handler: async ({ game }) => {
      const out = await today();
      const text = toText(out.post);
      if (!game) return text;
      const section = text.split('\n== ').find((s) => s.startsWith(game));
      return section ? `== ${section}` : `No section for ${game}.`;
    },
  },
  {
    name: 'proposal_status',
    description: 'Where a proposal stands: status history with who and when.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    handler: async ({ id }) => {
      await today();
      const p = await ledger.get(id);
      if (!p) return `No proposal ${id}.`;
      const steps = p.history.map((h) => `${h.status} ${h.at} by ${h.by}`).join('\n');
      return `${p.id} ${p.campaign}: ${p.step.lever} ${p.step.from} -> ${p.step.to}\n${steps}`;
    },
  },
  {
    name: 'scorecard',
    description: 'How applied changes worked out, per network lever: win rate and counts.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const s = summarize(DEMO_OUTCOMES);
      return Object.entries(s)
        .map(([k, v]) => `${k}: ${v.improved} improved, ${v.neutral} neutral, ${v.worse} worse, ${v.inconclusive} inconclusive (win rate ${v.winRate})`)
        .join('\n');
    },
  },
];

module.exports = { TOOLS };
