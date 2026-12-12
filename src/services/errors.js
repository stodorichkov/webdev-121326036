// A service error carries a kind and a message a person can read; the HTTP layer maps the kind to a status.
export class ServiceError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind; // 'invalid' | 'unauthenticated' | 'forbidden' | 'not_found' | 'conflict' | 'rate_limited'
  }
}
