'use strict';

/**
 * Does the work of a click, after Slack has already been answered.
 *
 * Apply:
 *   approver? -> proposal open? -> not expired? -> claim (one winner)
 *   -> mode off / dry / live (read at click time, so a switch also stops old buttons)
 *   -> read the live value: refuse as "stale" if it moved since the post
 *   -> write -> read back: "check" and an alert if it did not land
 *   -> change log entry -> ledger
 *
 * Skip records who and why; the case then stays quiet for a while.
 * Undo restores the old value only if the live value is still what Apply set.
 *
 * adapters[network] = { read(campaignId, lever), write(campaignId, lever, value) }
 */

function createWorker({ ledger, adapters, getSettings, changelog = async () => {}, alert = async () => {}, now = () => new Date() }) {
  async function guard(click, settings) {
    if (!settings.apply.approvers.includes(click.user)) return { result: 'refused', reason: 'not an approver' };
    const p = await ledger.get(click.proposalId);
    if (!p) return { result: 'refused', reason: 'unknown proposal' };
    return { p };
  }

  async function apply(click) {
    const settings = await getSettings();
    const g = await guard(click, settings);
    if (g.result) return g;
    const { p } = g;
    const at = now().toISOString();

    if (p.status !== 'open') return { result: 'refused', reason: `already ${p.status}` };
    if (now() - Date.parse(p.createdAt) > settings.expiryHours * 3600e3) {
      await ledger.transition(p.id, 'expired', { at, by: 'agent' });
      return { result: 'expired' };
    }
    if (settings.apply.mode === 'off') return { result: 'refused', reason: 'apply is switched off' };
    if (!(await ledger.claim(p.id, click.id))) return { result: 'duplicate' };

    try {
      const adapter = adapters[p.network];
      const dry = settings.apply.mode !== 'live' || !settings.apply.live[p.network] || p.test;
      const { lever, from, to } = p.step;

      const live = await adapter.read(p.campaignId, lever);
      if (live !== from) {
        await ledger.transition(p.id, 'stale', { at, by: click.user, live });
        return { result: 'stale', live, expected: from };
      }
      if (dry) {
        await ledger.release(p.id);
        return { result: 'dry-ok', wouldWrite: { lever, from, to } };
      }

      await adapter.write(p.campaignId, lever, to);
      const after = await adapter.read(p.campaignId, lever);
      if (after !== to) {
        await ledger.transition(p.id, 'check', { at, by: click.user, readBack: after });
        await alert({ level: 'error', proposalId: p.id, message: `write did not land: read ${after}, expected ${to}` });
        return { result: 'check', readBack: after };
      }
      await ledger.transition(p.id, 'applied', { at, by: click.user });
      await changelog({ at, by: click.user, campaignId: p.campaignId, campaign: p.campaign, lever, from, to, proposalId: p.id });
      return { result: 'applied' };
    } catch (e) {
      await ledger.transition(p.id, 'failed', { at, by: click.user, error: e.message });
      await alert({ level: 'error', proposalId: p.id, message: e.message });
      return { result: 'failed', error: e.message };
    }
  }

  async function skip(click) {
    const settings = await getSettings();
    const g = await guard(click, settings);
    if (g.result) return g;
    if (g.p.status !== 'open') return { result: 'refused', reason: `already ${g.p.status}` };
    await ledger.transition(g.p.id, 'skipped', { at: now().toISOString(), by: click.user, reason: click.reason || null });
    return { result: 'skipped' };
  }

  async function undo(click) {
    const settings = await getSettings();
    const g = await guard(click, settings);
    if (g.result) return g;
    const { p } = g;
    if (p.status !== 'applied' && p.status !== 'check') return { result: 'refused', reason: `cannot undo ${p.status}` };
    const { lever, from, to } = p.step;
    const adapter = adapters[p.network];
    const live = await adapter.read(p.campaignId, lever);
    if (live !== to) return { result: 'stale', live, expected: to };
    await adapter.write(p.campaignId, lever, from);
    const at = now().toISOString();
    await ledger.transition(p.id, 'undone', { at, by: click.user });
    await changelog({ at, by: click.user, campaignId: p.campaignId, campaign: p.campaign, lever, from: to, to: from, proposalId: p.id, undo: true });
    return { result: 'undone' };
  }

  const handlers = { apply, skip, undo };
  return {
    ...handlers,
    async process(click) {
      const h = handlers[click.action];
      return h ? h(click) : { result: 'refused', reason: `unknown action ${click.action}` };
    },
  };
}

module.exports = { createWorker };
