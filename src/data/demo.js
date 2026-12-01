'use strict';

/**
 * Deterministic demo data: campaign x day rows for two made-up games on three
 * made-up networks. Each campaign tells one story the agent should notice.
 * Production pulls the same row shape from the BI layer.
 *
 * Story functions take age in days (0 = the newest day).
 *
 * Row: { day, game, network, campaignId, campaign, spend, installs, revenue,
 *        goalRoas, budget, roasTarget }
 */

const { addDays, diffDays } = require('../dates');

const CAMPAIGNS = [
  // ROAS slides well under goal: cut
  { id: 'a1', game: 'Game A', network: 'net-a', name: 'Game A / US / Android', budget: 400, roasTarget: 0.12, goal: 0.12, cpi: () => 3, roas: (age) => 0.06 + 0.004 * age },
  // ROAS well over goal: room to scale
  { id: 'a2', game: 'Game A', network: 'net-b', name: 'Game A / UK / iOS', budget: 300, goal: 0.1, cpi: () => 4, roas: () => 0.15 },
  // tiny spend: thin sample, must be held
  { id: 'a3', game: 'Game A', network: 'net-a', name: 'Game A / DE / Android', budget: 30, roasTarget: 0.1, goal: 0.1, cpi: () => 12, roas: () => 0.05 },
  // CPI jumps in the last week, ROAS fine: context only
  { id: 'b1', game: 'Game B', network: 'net-b', name: 'Game B / US / iOS', budget: 500, goal: 0.08, cpi: (age) => (age < 7 ? 5 : 3), roas: () => 0.085 },
  // under goal on a network with no write path: flag for a person
  { id: 'b2', game: 'Game B', network: 'net-c', name: 'Game B / JP / Android', budget: 250, goal: 0.09, cpi: () => 2.5, roas: () => 0.06 },
];

function rowsFor(c, from, to) {
  const rows = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const age = diffDays(to, day);
    const spend = Math.round(c.budget * (0.92 + 0.08 * Math.cos(age)) * 100) / 100;
    rows.push({
      day,
      game: c.game,
      network: c.network,
      campaignId: c.id,
      campaign: c.name,
      spend,
      installs: Math.round(spend / c.cpi(age)),
      revenue: Math.round(spend * c.roas(age) * 100) / 100,
      goalRoas: c.goal,
      budget: c.budget,
      roasTarget: c.roasTarget ?? null,
    });
  }
  return rows;
}

function createDemoSource({ campaigns = CAMPAIGNS } = {}) {
  return {
    async rows({ game, from, to }) {
      return campaigns.filter((c) => c.game === game).flatMap((c) => rowsFor(c, from, to));
    },
    games() {
      return [...new Set(campaigns.map((c) => c.game))];
    },
  };
}

module.exports = { createDemoSource, CAMPAIGNS };
