// The site's information architecture: which repository Markdown becomes which page, and the
// sidebar tree (see `defineSiteManifest` in @xtandard/kit/site). scripts/sync.ts and
// astro.config.ts both read it, so a page and its sidebar entry cannot drift.
//
// The Markdown in the repository (README.md, docs/*.md) stays the single source of truth: it is
// what GitHub and npm render. A page is one of:
//   - a whole repository file (`src`);
//   - some H2 sections of one (`src` + `sections`, optionally `intro` for the text above the first
//     H2) — how README.md is split into several pages;
//   - a page written for the site only (`site`, relative to site/content/).
// A page marked `pending: true` is a guide that hasn't landed yet: while its `src` is missing the
// page and its sidebar entry are left out and links to it point at GitHub.
// The origin and base come from SITE_ORIGIN / SITE_BASE when pages.yml sets them.
import { fileURLToPath } from "node:url";
import { defineSiteManifest } from "@xtandard/kit/site";

const adrs: [file: string, label: string][] = [
  ["0001-single-package-subpath-exports.md", "0001 · Subpath exports"],
  ["0002-catalog-as-code.md", "0002 · Catalog as code"],
  ["0003-storage-grants.md", "0003 · Storage & grants"],
  ["0004-subjects.md", "0004 · Subjects"],
  ["0005-check-semantics.md", "0005 · Check semantics"],
  ["0006-auth-provider-contract.md", "0006 · Auth provider contract"],
  ["0007-better-auth.md", "0007 · better-auth"],
  ["0008-http-api.md", "0008 · HTTP API"],
  ["0009-react.md", "0009 · React & SSR"],
  ["0010-admin-panel.md", "0010 · Admin panel"],
  ["0011-ecosystem.md", "0011 · Ecosystem bridges"],
  ["0012-non-goals.md", "0012 · Non-goals"],
  ["0013-rebac.md", "0013 · ReBAC"],
];

export const manifest = defineSiteManifest({
  repoRoot: fileURLToPath(new URL("../", import.meta.url)),
  repoSlug: "xantiagoma/xtandard-permissions",
  packageName: "@xtandard/permissions",
  // The root import's module name: `@xtandard/permissions` is documented at /api/permissions/.
  rootModule: "permissions",
  base: "/xtandard-permissions",
  home: { slug: "", site: "index.mdx" },
  sidebar: [
    {
      label: "Start here",
      items: [
        { slug: "getting-started", src: "docs/GETTING_STARTED.md", label: "Getting started" },
        {
          slug: "guides/why",
          src: "README.md",
          sections: ["Why another permissions tool?"],
          title: "Why @xtandard/permissions",
          label: "Why",
        },
        {
          slug: "guides/quickstart",
          src: "README.md",
          sections: ["Quick start", "The catalog", "Checks"],
          title: "Quick start",
          label: "Quick start",
        },
        {
          slug: "guides/features",
          src: "README.md",
          sections: ["Features"],
          title: "Features",
          label: "Features",
        },
        {
          slug: "guides/subpath-exports",
          src: "README.md",
          sections: ["Subpath exports"],
          title: "Subpath exports",
          label: "Subpath exports",
        },
      ],
    },
    {
      label: "Concepts",
      items: [
        { slug: "concepts/catalog", src: "docs/CATALOG.md", label: "Catalog" },
        { slug: "concepts/checks", src: "docs/CHECKS.md", label: "Checks" },
        // Written by the ReBAC work (ADR 0013); left out until the file exists.
        {
          slug: "concepts/rebac",
          src: "docs/REBAC.md",
          label: "Relationships (ReBAC)",
          pending: true,
        },
        { slug: "concepts/architecture", src: "docs/ARCHITECTURE.md", label: "Architecture" },
        { slug: "concepts/hooks", src: "docs/HOOKS.md", label: "Hooks & events" },
      ],
    },
    {
      label: "Integrations",
      items: [
        { slug: "integrations/auth", src: "docs/AUTH.md", label: "Auth & better-auth" },
        {
          slug: "integrations/ecosystem",
          src: "docs/ECOSYSTEM.md",
          label: "Entitlements, audit & webhooks",
        },
        { slug: "storage", src: "docs/STORAGE.md", label: "Storage" },
      ],
    },
    {
      label: "UI & API",
      items: [
        { slug: "ui/admin", src: "docs/UI.md", label: "Admin UI" },
        { slug: "ui/react", src: "docs/REACT.md", label: "React" },
        { slug: "reference/http-api", src: "docs/HTTP_API.md", label: "HTTP API" },
        { slug: "security/authorization", src: "docs/AUTHORIZATION.md", label: "Authorization" },
      ],
    },
    {
      label: "Operations",
      items: [
        { slug: "operations/deployment", src: "docs/DEPLOYMENT.md", label: "Deployment" },
        { slug: "operations/testing", src: "docs/TESTING.md", label: "Testing" },
      ],
    },
    // starlight-typedoc's "API reference" group is inserted here by astro.config.ts.
    {
      label: "Project",
      items: [
        {
          slug: "project/ecosystem",
          src: "README.md",
          sections: ["The xtandard ecosystem"],
          title: "The xtandard ecosystem",
          label: "xtandard ecosystem",
        },
        { slug: "project/changelog", src: "CHANGELOG.md", label: "Changelog" },
        {
          slug: "project/research",
          src: "docs/research/landscape.md",
          label: "Landscape research",
        },
        { slug: "project/brand", src: "docs/BRAND.md", label: "Brand" },
        {
          label: "Architecture decisions",
          collapsed: true,
          items: [
            { slug: "project/adr", src: "docs/ADR/README.md", label: "Index" },
            ...adrs.map(([file, label]) => ({
              slug: `project/adr/${file.slice(0, 4)}`,
              src: `docs/ADR/${file}`,
              label,
            })),
          ],
        },
        { slug: "project/releases", src: "docs/RELEASES.md", label: "Releases", internal: true },
        { label: "npm", link: "https://www.npmjs.com/package/@xtandard/permissions" },
      ],
    },
  ],
});
