# Releases

ZeroVer (`0.x`): the API is stabilizing; minor bumps may break, patch bumps don't. Releases are cut
manually with the flow below — **not** `changelogen --release` (its auto-tag once tagged a pre-bump
commit in a sibling repo).

> **Before the first release:** `@xtandard/lib` is linked from a local checkout
> (`file:` dependency) until 0.8.0 (with `/policy`) is on npm. Switch `package.json` to the published
> range first; CI can't go green before that.

## The first publish (once)

npm only lets you configure a trusted publisher on a package that exists, so `v0.1.0` is published by
hand from a maintainer's machine, and every later version goes through `release.yml`:

```sh
git checkout v0.1.0 && bun install --frozen-lockfile
bun run build && bunx publint && npm pack --dry-run      # what will ship
npm publish --access public --provenance=false           # 2FA prompt; provenance needs CI
# then, once, allow this repo's workflow to publish:
npx npm@latest trust github @xtandard/permissions --repo xantiagoma/xtandard-permissions --file release.yml --allow-publish
gh release create v0.1.0 --title v0.1.0 --notes-file <(awk '/^## v0.1.0/{on=1;next} on&&/^## /{exit} on' CHANGELOG.md)
```

## The flow

```sh
export NODE_OPTIONS=            # a stale preload breaks husky under node

# 1. Preview the changelog since the last tag
bunx changelogen --from vPREV --to HEAD

# 2. Bump + record
npm pkg set version=X.Y.Z
#    replace "Unreleased" in CHANGELOG.md with the version entry from the preview
bun run format                  # ALWAYS before committing, even docs-only
git add -A && git commit -m "chore(release): vX.Y.Z"

# 3. Tag and push — main FIRST, tag second
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin main
git push origin vX.Y.Z

# 4. Verify the tag dereferences to the release commit
git ls-remote origin 'refs/tags/vX.Y.Z^{}'

# 5. Watch the Release workflow (build → publint → npm publish --provenance → GitHub Release)
gh run watch

# 6. Confirm
npm view @xtandard/permissions version
```

Requirements: npm **trusted publishing** (OIDC) for this repo + `release.yml` — no token to store or
rotate — and `.npmrc` keeps `provenance=true`.

**Publish failed for a tag?** Re-run it without cutting a new version:
`gh workflow run release.yml -f tag=vX.Y.Z`.

## Conventional commits

Scopes: `catalog`, `engine`, `storage`, `auth`, `better-auth`, `bridges`, `hooks`, `server`, `ui`,
`react`, `cli`, `examples`, `brand`, `docs`, `site`, `ci`. The changelog is generated from these —
write them for the reader.
