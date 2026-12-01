'use strict';

/**
 * Every proposal is one ledger record with its full status history: who did
 * what, when, and what the network said. This is the audit trail and the input
 * to the outcome scorecard.
 *
 * In production this is a database with transactions; claim() is the
 * one-winner step that stops a double click from applying twice.
 */

const TRANSITIONS = {
  open: ['applied', 'skipped', 'expired', 'stale', 'failed', 'check'],
  applied: ['undone'],
  check: ['applied', 'undone'],
  stale: [],
  skipped: [],
  expired: [],
  failed: ['open'],
  undone: [],
};

class MemoryLedger {
  constructor() {
    this.records = new Map();
    this.next = 1;
  }

  async create(fields, at) {
    const id = `p${this.next++}`;
    const record = { ...fields, id, status: 'open', claimedBy: null, history: [{ status: 'open', at, by: 'agent' }] };
    this.records.set(id, record);
    return record;
  }

  async get(id) {
    return this.records.get(id) || null;
  }

  async list(filter = () => true) {
    return [...this.records.values()].filter(filter);
  }

  /** Atomic in production (a transaction): only the first claimer wins. */
  async claim(id, clickId) {
    const r = this.records.get(id);
    if (!r || r.claimedBy) return false;
    r.claimedBy = clickId;
    return true;
  }

  async release(id) {
    const r = this.records.get(id);
    if (r) r.claimedBy = null;
  }

  async transition(id, status, { at, by, ...meta } = {}) {
    const r = this.records.get(id);
    if (!r) throw new Error(`ledger: unknown proposal ${id}`);
    if (!TRANSITIONS[r.status].includes(status)) throw new Error(`ledger: ${r.status} -> ${status} not allowed`);
    r.status = status;
    r.history.push({ status, at, by, ...meta });
    return r;
  }
}

module.exports = { MemoryLedger, TRANSITIONS };
