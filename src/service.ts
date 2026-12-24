import type { Bill, BillProvider, BillRequest } from './types.js';

export interface BillResult extends Bill {
  provider: string;
  fetchedAt: string;
  /** true when this bill came from memory and not from a new fetch */
  cached: boolean;
}

/** Reuses fetched bills, in memory only, and joins identical requests that arrive together. */
export class BillService {
  private readonly cache = new Map<string, { at: number; bill: BillResult }>();
  private readonly running = new Map<string, Promise<BillResult>>();

  constructor(private readonly provider: BillProvider, private readonly cacheMs: number) {}

  async get(req: BillRequest, refresh = false): Promise<BillResult> {
    const key = req.serviceNumber;
    for (const [k, v] of this.cache) if (Date.now() - v.at >= this.cacheMs) this.cache.delete(k);
    const hit = this.cache.get(key);
    if (hit && !refresh) return { ...hit.bill, cached: true };

    let job = this.running.get(key);
    if (!job) {
      job = this.provider.fetchBill(req).then((bill) => {
        const result = { ...bill, provider: this.provider.name, fetchedAt: new Date().toISOString(), cached: false };
        this.cache.set(key, { at: Date.now(), bill: result });
        return result;
      });
      this.running.set(key, job);
      const done = () => this.running.delete(key);
      job.then(done, done);
    }
    return job;
  }
}
