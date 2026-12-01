'use strict';

/**
 * Slack request signing: HMAC-SHA256 of "v0:<timestamp>:<raw body>" with the
 * app's signing secret. Old timestamps are refused so a captured request
 * cannot be replayed.
 */

const crypto = require('crypto');

const MAX_AGE_SECONDS = 300;

function sign(secret, timestamp, body) {
  return `v0=${crypto.createHmac('sha256', secret).update(`v0:${timestamp}:${body}`).digest('hex')}`;
}

function verifySlackRequest({ secret, timestamp, signature, body, now = Date.now() }) {
  if (!secret || !timestamp || !signature) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > MAX_AGE_SECONDS) return false;
  const expected = Buffer.from(sign(secret, timestamp, body));
  const given = Buffer.from(String(signature));
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

module.exports = { verifySlackRequest, sign };
