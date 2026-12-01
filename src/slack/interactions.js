'use strict';

/**
 * The Slack button endpoint. Slack wants an answer within 3 seconds, and a
 * network write can take longer, so this does only the fast part:
 *   verify the signature -> queue the click -> swap the button for "Applying..."
 * A separate worker picks the click off the queue (see apply/worker.js) and
 * edits the message with the result.
 */

const { verifySlackRequest } = require('./verify');

const ACTIONS = { ua_apply: 'apply', ua_skip: 'skip', ua_undo: 'undo' };
const PENDING = { apply: 'Applying...', skip: 'Skipping...', undo: 'Undoing...' };

function createInteractionHandler({ secret, queue, now = () => Date.now(), newId }) {
  let n = 0;
  const id = newId || (() => `c${now()}-${++n}`);

  return async function handle({ headers, rawBody }) {
    const ok = verifySlackRequest({
      secret,
      timestamp: headers['x-slack-request-timestamp'],
      signature: headers['x-slack-signature'],
      body: rawBody,
      now: now(),
    });
    if (!ok) return { status: 401, body: 'bad signature' };

    const payload = JSON.parse(new URLSearchParams(rawBody).get('payload') || '{}');
    const action = payload.actions && payload.actions[0];
    const kind = action && ACTIONS[action.action_id];
    if (!kind) return { status: 200, body: '' };

    const click = {
      id: id(),
      action: kind,
      proposalId: action.value,
      user: payload.user && payload.user.id,
      channel: payload.channel && payload.channel.id,
      messageTs: payload.message && payload.message.ts,
      at: new Date(now()).toISOString(),
    };
    await queue.push(click);
    return { status: 200, body: { replace_block: action.block_id, text: PENDING[kind] }, click };
  };
}

module.exports = { createInteractionHandler };
