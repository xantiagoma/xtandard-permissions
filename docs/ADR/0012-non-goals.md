# ADR 0012 — Non-goals for 0.1

**Status:** Accepted

- A Zanzibar **server**: consistency tokens (zookies), distributed watch, precomputed
  (Leopard-style) indexes. Embedded ReBAC is in scope since ADR 0013.
- Policy-as-data languages (Rego, Cedar, Polar). Rules are TypeScript in the catalog.
- SSO / identity: the host's auth library owns identity (ADR 0006).
- Groups and organization-scoped grants (planned; the key layout leaves room for typed subject ids).
- Async rules (ADR 0005): load facts first.
- A secondary index for listing grants by permission (scan in 0.1, ADR 0003).
