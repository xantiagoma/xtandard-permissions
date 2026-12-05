# ADR 0004 — Subjects

**Status:** Accepted

## Decision

- A subject is an opaque string id. In 0.1 subjects are users; groups, organizations and
  per-resource (ReBAC) relations are deferred (ADR 0012). The id format is the host's (better-auth
  user id, JWT `sub`, …).
- The effective role is resolved as: stored role assignment (`setRole`) if present, else the role
  the auth provider reports (parsed by the catalog: unknown → `defaultRole`, several → the most
  privileged known one), else `guestRole` when there is no subject.
- 0.2: the engine's `roleSource` can hand role ownership to the auth provider, and `lookupSubject`
  resolves the provider's role by id (ADR 0014).
- An empty or missing subject id is never accepted: `NoSubjectError`, never `""`.

## Consequences

Apps whose auth library already stores roles (better-auth's admin plugin, Clerk metadata) keep them
there; apps without roles can assign them from the panel.
