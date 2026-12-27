// KV and not R2: R2 asks for a payment card even on the free plan.
export class KvFiles {
  constructor(namespace) { this.namespace = namespace; }

  async put(id, stream, days) {
    await this.namespace.put(`${id}.zip`, stream, { expirationTtl: days * 86400 });
  }

  get(id) { return this.namespace.get(`${id}.zip`, 'stream'); }
}
