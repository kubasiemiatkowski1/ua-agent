'use strict';

/**
 * The daily run, once per game:
 *   1. pull campaign x day rows
 *   2. metrics from summed parts, ROAS on a matured window
 *   3. fixed rules flag problems; thin samples become holds
 *   4. case memory: streaks, quiet skips, levers still reading
 *   5. AI review: rank, one line, lever and direction (guarded)
 *   6. step table sizes the move; the autonomy ladder decides flag / propose / apply
 *   7. ledger record per proposal, then one Slack post
 *
 * dry: build everything, write nothing (no ledger, no post). Used for replays
 * and the on-demand run from the web app.
 */

const { addDays } = require('./dates');
const { summarize } = require('./engine/metrics');
const { evaluate } = require('./engine/rules');
const { applyCases } = require('./engine/cases');
const { review } = require('./review/review');
const { stepFor } = require('./review/steps');
const { levelFor } = require('./scorecard/autonomy');
const { buildDailyPost } = require('./slack/post');
const { NETWORKS } = require('./config');

const LOOK_AGAIN_DAYS = { budget: 3, roasTarget: 5 };

function noButtonReason(flag, r, step, level) {
  if (flag.context) return 'context only';
  if (!Object.keys(NETWORKS[flag.network]?.levers || {}).length) return 'no safe write path on this network, change it by hand';
  if (!r || !r.lever) return 'no grounded suggestion from the review';
  if (flag.blockedLevers[r.lever]) return `${r.lever} ${flag.blockedLevers[r.lever]}`;
  if (!step) return 'already at the floor';
  if (level < 2) return 'apply is switched off';
  return null;
}

async function runDaily({ day, games, source, llm, ledger, history = {}, settings, scorecard = {}, autoApply, dry = false, now = () => new Date() }) {
  if (!settings.enabled) return { skipped: 'agent switched off' };
  const from = addDays(day, -(2 * settings.windowDays + settings.maturityDays));
  const test = dry || settings.apply.mode !== 'live';
  const results = [];
  let cases = history.cases || {};

  for (const game of games) {
    const rows = await source.rows({ game, from, to: day });
    const metrics = summarize(rows, { endDay: day, windowDays: settings.windowDays, maturityDays: settings.maturityDays });
    const { flags, holds } = evaluate(metrics, settings);
    const c = applyCases(flags, { ...history, cases }, { today: day, skipQuietDays: settings.skipQuietDays, leverWaitDays: settings.leverWaitDays });
    cases = { ...cases, ...c.cases };

    const rev = await review({ flags: c.active, llm, settings });
    const byKey = new Map(c.active.map((f) => [f.key, f]));
    const items = [];

    for (const r of rev.items) {
      const flag = byKey.get(r.id);
      const usable = r.lever && !flag.context && !flag.blockedLevers[r.lever];
      const step = usable
        ? stepFor({ network: flag.network, lever: r.lever, direction: flag.direction, current: flag.levers[r.lever], gap: flag.gap, gapBand: settings.gapBand })
        : null;
      const level = usable ? levelFor({ network: flag.network, lever: r.lever, settings, scorecard }) : 1;
      const item = { flag, line: r.line, level: step ? level : 1, proposal: null, noButton: noButtonReason(flag, r, step, level), lookAgainDays: LOOK_AGAIN_DAYS[r.lever] };

      if (step && level >= 2) {
        const fields = { day, game, campaignId: flag.campaignId, campaign: flag.campaign, network: flag.network, ruleId: flag.ruleId, direction: flag.direction, line: r.line, step, level, test, createdAt: now().toISOString() };
        item.proposal = dry ? { id: `dry-${flag.key}`, ...fields } : await ledger.create(fields, fields.createdAt);
        item.noButton = null;
        if (level >= 3 && !dry && autoApply) item.autoResult = await autoApply(item.proposal);
      }
      items.push(item);
    }
    results.push({ game, items, holds, quiet: c.quiet, note: rev.note, dropped: rev.dropped });
  }

  return { results, post: buildDailyPost({ day, results, test }), cases };
}

module.exports = { runDaily };
