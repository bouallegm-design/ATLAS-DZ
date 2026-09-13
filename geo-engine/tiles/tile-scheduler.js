// P4 — TileScheduler : file de priorite + concurrence bornee + annulation.
//
// Un job = { key, priority, run(signal), onDone(result) }.
//  - `priority` : plus haut = traite en premier (le TileManager encode
//    la distance au centre du viewport et le zoom).
//  - `signal`   : { cancelled: boolean } — le run DOIT le consulter entre
//    ses etapes ; un job annule en cours devient inerte et son onDone
//    recoit { cancelled: true }.
//  - annulation : un job en file est retire et son onDone recoit
//    { cancelled: true } ; un job actif recoit signal.cancelled = true.
//  - un job deja en file ou actif ne peut pas etre re-enqueue (dedup).
export class TileScheduler {
  constructor(options = {}) {
    this.concurrency = Math.max(1, options.concurrency ?? 2);
    this.queue = [];
    this.active = new Map(); // key -> { job, signal }
    this.stats = { scheduled: 0, started: 0, completed: 0, cancelled: 0 };
  }

  enqueue(job) {
    if (!job?.key || typeof job.run !== 'function') throw new RangeError('job invalide : key + run requis');
    if (this.queue.some((entry) => entry.job.key === job.key) || this.active.has(job.key)) return null;
    this.queue.push({ job, insertedAt: ++this.stats.scheduled });
    this._pump();
    return job.key;
  }

  cancel(key) {
    const idx = this.queue.findIndex((entry) => entry.job.key === key);
    if (idx !== -1) {
      const [entry] = this.queue.splice(idx, 1);
      this.stats.cancelled += 1;
      entry.job.onDone?.({ cancelled: true });
      return true;
    }
    const active = this.active.get(key);
    if (active) {
      active.signal.cancelled = true;
      this.stats.cancelled += 1;
      return true;
    }
    return false;
  }

  cancelAll() {
    [...this.queue.map((entry) => entry.job.key), ...this.active.keys()].forEach((key) => this.cancel(key));
  }

  get pendingCount() { return this.queue.length; }
  get activeCount() { return this.active.size; }
  get idle() { return this.queue.length === 0 && this.active.size === 0; }

  _pump() {
    while (this.active.size < this.concurrency && this.queue.length) {
      let bestIndex = 0;
      for (let i = 1; i < this.queue.length; i += 1) {
        if (this.queue[i].job.priority > this.queue[bestIndex].job.priority) bestIndex = i;
      }
      const [entry] = this.queue.splice(bestIndex, 1);
      const { job } = entry;
      const signal = { cancelled: false };
      this.active.set(job.key, { job, signal });
      this.stats.started += 1;
      // Lancement asynchrone (microtask) : le call site de enqueue est
      // jamais bloque par l'execution du job.
      void (async () => {
        let result;
        try {
          result = await job.run(signal);
        } catch (error) {
          result = { error };
        }
        this.active.delete(job.key);
        this.stats.completed += 1;
        job.onDone?.(signal.cancelled ? { cancelled: true } : result);
        this._pump();
      })();
    }
  }
}
