# ADR 0010 — Admin panel

**Status:** Accepted

## Decision

The SPA uses the kit UI shell (same stack as the siblings) and ships in `dist/ui`. Views:

1. **Subjects:** known subjects (any with a record, a grant or history), their effective role and
   grants; set role.
2. **Subject detail:** grants with who granted them, when, why and expiry; grant (with reason and
   optional expiry) / revoke (with reason).
3. **Catalog:** roles (ordered, with labels), assignable permissions, manager roles.
4. **Check playground:** subject (or role) + path + JSON data → allowed/denied with the explanation
   (role, permissions seen, constant/predicate/threw/missing, grant if `directGrants`).
5. **History:** grant/revoke/role entries, filterable by subject.

Embeddable via `/react/embed`; mounted standalone by every adapter and the Docker image.
