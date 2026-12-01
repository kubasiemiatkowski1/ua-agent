'use strict';

/**
 * Settings and the network registry. Every number here is a placeholder that
 * shows the shape of the system, not advice on how to run campaigns.
 *
 * In production, settings live in a database and are read at run time and at
 * click time, so switches take effect without a deploy. The step table stays
 * in code: changing how far the agent can move a lever goes through review.
 */

const DEFAULTS = {
  enabled: true,
  reviewEnabled: true,      // false: post rule flags only, no AI
  windowDays: 7,            // current window
  maturityDays: 2,          // revenue needs time: ROAS uses a window shifted back this far
  minInstalls: 30,          // thin sample below this: hold, never act
  roas: { below: 0.85, above: 1.25 }, // actual / goal ROAS bands
  cpiSpike: 1.4,            // CPI vs the prior window, context only
  gapBand: 0.25,            // this far from goal -> a larger step
  expiryHours: 24,          // a button on old numbers stops working
  leverWaitDays: 3,         // after the agent changes a lever, let it read first
  skipQuietDays: 5,         // a skipped case stays quiet this long
  apply: {
    mode: 'dry',            // off: no buttons | dry: every check, no write | live
    live: {},               // per network: true to write for real
    approvers: [],          // Slack user ids allowed to click
  },
  autonomy: {},             // "network:lever" -> max level (default 2)
  evidence: { minOutcomes: 10, minWinRate: 0.6, maxWorseRate: 0.15 },
  model: 'model-large',
};

/** Levers per network: base step, cap and floor (fractions of the current value). */
const NETWORKS = {
  'net-a': {
    label: 'Network A',
    levers: {
      budget: { base: 0.1, cap: 0.3, min: 50 },
      roasTarget: { base: 0.05, cap: 0.12, min: 0.01 },
    },
  },
  'net-b': {
    label: 'Network B',
    levers: { budget: { base: 0.15, cap: 0.25, min: 100 } },
  },
  'net-c': {
    label: 'Network C',
    levers: {}, // no safe one-click write path: the agent flags, a person acts
  },
};

function isObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) out[k] = isObject(v) && isObject(base[k]) ? merge(base[k], v) : v;
  return out;
}

function settingsWith(overrides) {
  return merge(DEFAULTS, overrides);
}

module.exports = { DEFAULTS, NETWORKS, settingsWith };
