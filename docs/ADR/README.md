# Architecture decisions

Each record states one decision, its context and its consequences. A deviation from the siblings
(`@xtandard/entitlements` is the template) gets a record here.

| #                                                | Decision                                                                                    |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| [0001](./0001-single-package-subpath-exports.md) | Single package, subpath exports (mirrors the family)                                        |
| [0002](./0002-catalog-as-code.md)                | Catalog as code: roles, assignable permissions, per-role rules; explicit default/guest role |
| [0003](./0003-storage-grants.md)                 | Storage: kit KV drivers, key-per-grant, idempotent grants, `grantedBy` as data, history log |
| [0004](./0004-subjects.md)                       | Subjects: users in 0.1; groups/orgs deferred; stored role vs provider role                  |
| [0005](./0005-check-semantics.md)                | Check semantics: sync rules only, thenable guard, direct grants, decision reasons           |
| [0006](./0006-auth-provider-contract.md)         | Auth provider contract (`PermissionsAuthProvider`) and its implementations                  |
| [0007](./0007-better-auth.md)                    | better-auth integration: server plugin + client plugin                                      |
| [0008](./0008-http-api.md)                       | HTTP API on the kit router; manage vs runtime actions                                       |
| [0009](./0009-react.md)                          | React: `useCan` / `<Can>` and SSR hydration via snapshots                                   |
| [0010](./0010-admin-panel.md)                    | Admin panel and embed                                                                       |
| [0011](./0011-ecosystem.md)                      | Ecosystem bridges; entitlements vs permissions; kit `delegatedAuthorization`                |
| [0012](./0012-non-goals.md)                      | Non-goals for 0.1 (narrowed by 0013: no Zanzibar server)                                    |
| [0013](./0013-rebac.md)                          | Embedded ReBAC in 0.1: the lib evaluates relations, the product stores and serves tuples    |
| [0014](./0014-role-source.md)                    | Role source: stored or external (auth-provider-owned) roles, and `lookupSubject`            |
