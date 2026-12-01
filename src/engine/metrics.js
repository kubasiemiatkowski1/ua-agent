'use strict';

/**
 * Turn campaign x day rows into one metrics record per campaign.
 *
 * Ratios are always computed from summed parts (total revenue / total spend),
 * never by averaging daily ratios: a quiet day with a wild ROAS would
 * otherwise count as much as a big day.
 *
 * ROAS uses a window shifted back by maturityDays, because the newest cohorts
 * have not earned their revenue yet.
 */

const { addDays } = require('../dates');

const ratio = (a, b) => (b ? a / b : null);
const round = (n, d = 4) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);

function sum(rows, from, to) {
  const t = { spend: 0, installs: 0, revenue: 0 };
  for (const r of rows) {
    if (r.day < from || r.day > to) continue;
    t.spend += r.spend;
    t.installs += r.installs;
    t.revenue += r.revenue;
  }
  return t;
}

function summarize(rows, { endDay, windowDays, maturityDays }) {
  const byCampaign = new Map();
  for (const r of rows) {
    if (!byCampaign.has(r.campaignId)) byCampaign.set(r.campaignId, []);
    byCampaign.get(r.campaignId).push(r);
  }

  const curFrom = addDays(endDay, -windowDays + 1);
  const maturedTo = addDays(endDay, -maturityDays);
  const maturedFrom = addDays(maturedTo, -windowDays + 1);
  const priorTo = addDays(curFrom, -1);
  const priorFrom = addDays(priorTo, -windowDays + 1);

  const out = [];
  for (const [id, rs] of byCampaign) {
    const latest = rs.reduce((a, b) => (b.day > a.day ? b : a));
    const cur = sum(rs, curFrom, endDay);
    const matured = sum(rs, maturedFrom, maturedTo);
    const prior = sum(rs, priorFrom, priorTo);
    out.push({
      id,
      game: latest.game,
      network: latest.network,
      campaign: latest.campaign,
      spend: round(cur.spend, 2),
      installs: cur.installs,
      cpi: round(ratio(cur.spend, cur.installs), 2),
      priorCpi: round(ratio(prior.spend, prior.installs), 2),
      roas: round(ratio(matured.revenue, matured.spend)),
      roasInstalls: matured.installs,
      goalRoas: latest.goalRoas,
      levers: { budget: latest.budget, roasTarget: latest.roasTarget },
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

module.exports = { summarize, round };
