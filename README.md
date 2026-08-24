# typst-doc-repo

Client-side studio for a documentation repo that keeps **Markdown content** and **Typst publish rules** as separate sources of truth. Writers get a WYSIWYG Markdown editor. Publishers edit Typst formatting as [Blockly](https://github.com/RaspberryPiFoundation/blockly) blocks. Typst WebAssembly loads in a worker after first paint and renders when it is ready.

The Vue/Vite/Vuetify/pnpm tooling matches [`example-powerplatform-document-routing`](https://github.com/josh-hemphill/example-powerplatform-document-routing): named exports, kebab-case domain modules, `@antfu/eslint-config`, Vitest coverage on domain logic, and a gzip budget that treats Typst/Blockly/Milkdown as engine chunks rather than shell JS.

## Layout

```text
workspace/                  developer content (sample + GitHub/GitLab target)
  workspace.json
  docs/*.md                 human-edited Markdown
  typst/rules.blocks.json   Blockly IR (source of truth for rules)
  typst/rules.typ           generated Typst (committed for CI / typort)
src/domain/                 markdown → Typst, rules IR → Typst (no WASM)
src/engines/typst/          worker + client; never imported from main except idle start
src/engines/blockly/        block definitions; Vue editor is an async island
src/adapters/               bundled sample + GitHub Contents/Trees + GitLab repository API
```

## Engine isolation

The shell (Vuetify, file tree, Pinia) is the only eager bundle.

| Engine                                   | When it loads                             | Thread                              |
| ---------------------------------------- | ----------------------------------------- | ----------------------------------- |
| Typst compiler + renderer WASM (~12 MiB) | `requestIdleCallback` after mount         | Web Worker                          |
| Milkdown Crepe WYSIWYG                   | Opening a `.md` file                      | Main, then unmounted when you leave |
| Blockly                                  | Opening `rules.blocks.json` / `rules.typ` | Main, then unmounted when you leave |

Markdown and Blockly are never mounted together. Preview talks to the worker over `postMessage` and drops stale compiles.

The browser compiler is `@myriaddreamin/typst.ts` **0.8.0-rc3** (Typst **0.15**). Preview and PDF never fetch the Typst Universe. Allowlisted packages are dual-vendored:

```text
public/typst-packages/preview/<name>/<version>/     studio (CSP-safe static assets)
workspace/typst/packages/preview/<name>/<version>/  sample docs repo (`typst compile --package-path typst/packages`)
```

Pins live in `src/domain/typst-packages.ts`. Refresh both trees with `pnpm vendor:typst-packages`. A workspace that lists different versions fails closed.

Compile pipeline (pure TypeScript, unit-tested without WASM):

```text
Markdown + frontmatter  +  TypstRuleProgram (Blockly IR)
        \                       /
         \                     /
          composeTypstDocument()
                     |
              Typst source
                     |
            worker svg / pdf  (+ vendored @preview packages)
```

`include-markdown` in the block program is the insertion point for the converted Markdown body. Page size, fonts, numbering, cover, outline, headers, and extra `#let` data live in the visual program so published output stays deterministic.

## Local development

```bash
corepack pnpm install
corepack pnpm dev
```

Open the Vite URL. The bundled `workspace/` sample loads immediately. Typst preview fills in after WASM initializes.

```bash
corepack pnpm check
corepack pnpm spike:typst-packages
corepack pnpm build
corepack pnpm check:bundle
corepack pnpm provision   # writes deploy/SCHEMA.md, SECURITY_ROLES.md, SOLUTION.md
```

## Two hosts

| Host                                      | Use when                                                                | Git I/O                                     | Recents                                                  | Tokens                                                           |
| ----------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------- |
| **Standalone** (`pnpm dev`, GitLab Pages) | Inner loop, public repos, GitLab that already sends CORS                | Browser `fetch` + PAT                       | `localStorage` in this browser                           | `sessionStorage` per GitLab origin                               |
| **Code App** (Power Apps)                 | Private / self-hosted GitLab, Entra sign-in, recents on another machine | Custom connector (no GitLab in the browser) | Dataverse user-owned rows + this browser’s dirty overlay | Per-user Power Platform connection. Never in the UI or share URL |

GitLab Pages is a good static host for people without Premium licenses. It does **not** make `/api/v4` same-origin and does not inherit GitLab project ACLs. The Code App is the path through CORS: Microsoft proxies GitLab, tokens stay in connections, and Save still fails closed on 403/404.

### Power Apps Code App (hosted)

`pnpm dev` and GitLab Pages stay standalone: hash router, `VITE_BASE`, no Power Apps Vite plugin.

To package for Code Apps (needs PAC auth + `power.config.json`):

```bash
cp power.config.example.json power.config.json   # or: pnpm power:init
pnpm power:run     # POWER_APPS=1 — plugin sets base ./ and prints the play URL
pnpm power:push    # POWER_APPS=1 pnpm build && pa app push
```

Do not set `POWER_APPS=1` on the Pages job. The plugin throws if `power.config.json` is missing and would override the Pages subdirectory base. If Code Apps CSP blocks dynamic `import()` of Typst/Blockly/Milkdown chunks, use `pnpm power:push:csp` (`POWER_APPS_COLLAPSE_ENGINES=1`). WASM still stays out of the eager shell.

Hosted recents use a user-owned Dataverse table (`tds_workspacerecent`). Until `pa app add data-source --connector dataverse --table tds_workspacerecent` generates `src/generated/services/WorkspaceRecentService.ts`, the hosted list is empty and the connect dialog opens. Dirty drafts stay in this browser’s `localStorage`.

Hosted GitLab I/O uses the custom connector, not a PAT in the UI. After `pa app add data-source` for the GitLab connector, set `VITE_GITLAB_CONNECTOR_HOST` (or register extra origins in `src/config/gitlab-connector-bindings.ts`). GitHub remotes remain standalone-only.

Operator runbook (enable Code Apps, DLP, CSP, per-user connections, share, unmanaged pack): [`deploy/README.md`](./deploy/README.md).

## Who it is for

Three roles share one studio URL. Tokens never go in the link.

| Role              | Job                           | Typical path                                                             |
| ----------------- | ----------------------------- | ------------------------------------------------------------------------ |
| Developer         | Point people at a docs branch | Paste a GitHub/GitLab URL, **Copy studio link**, send that               |
| Reviewer / writer | Small Markdown edits          | Open the link, edit `.md`, **Save** back to the branch                   |
| Publisher         | Official formatting           | Open the same link, edit Typst rules as blocks, **Save**, **Export PDF** |

Several in-progress documents are several repos or branches. The **Workspaces** menu lists up to 16 copies kept in this browser, including unpublished edits. Hopping does not require a pull request. **Save** publishes only the workspace you are looking at.

### Share link

After the studio is hosted, a developer copy looks like:

```text
https://studio.example/#/?w=github&owner=acme&repo=handbook&ref=docs-review&root=workspace&file=docs/intro.md
https://studio.example/#/?w=gitlab&origin=https://gitlab.example.com&project=pub/handbook&ref=main&root=workspace
```

Reviewers can also paste a normal forge URL (`https://github.com/acme/handbook/tree/docs-review/workspace`). Public repos open without a token. Private repos prompt for a token in this browser session only.

## GitHub and GitLab developer repos

Connect a repository that contains `workspace.json` (see `workspace/` in this repo). GitHub.com, GitLab.com, and **self-hosted GitLab** instances are supported. A token is optional for public reads and required for private repos or Save. Tokens are kept in `sessionStorage` only.

Writes update dirty files on the connected branch (GitHub Contents API, or GitLab `repository/files` with `last_commit_id` for concurrency).

### Hosted GitLab

Enter the instance origin (`https://gitlab.com` or `https://gitlab.example.com`) and the full project path, including subgroups (`group/sub/project`).

**Standalone** (`pnpm dev`, GitLab Pages): the studio calls `{origin}/api/v4` from the browser. GitLab.com usually allows that CORS request. Self-hosted instances often do not. Either:

1. Allow this app's origin in the GitLab CORS configuration, or
2. Put `/api/v4` behind a same-origin reverse proxy and set `VITE_GITLAB_API_BASE_URL` (see `.env.example`).

A personal access token with `read_repository` and `write_repository` (or `api`) is enough. **Each GitLab instance has its own token** in this browser session; hopping from gitlab.com to a self-hosted host does not overwrite the other token.

**Code App:** the browser does not call GitLab. Generated connector services proxy through Power Platform. Tokens stay in per-origin connections. The connect dialog hides PAT fields and reports whether a connection exists for the current host.

### GitLab Pages

Hosting this studio as **GitLab Pages on the same instance** is a good place to run it: reviewers already trust that GitLab, share links stay on-instance, and the hash router does not need SPA rewrites. It does **not** make the GitLab API same-origin. Pages is served from a pages host (`group.pages.gitlab.example.com` or `group.gitlab.io`); the API is still `{gitlab origin}/api/v4`. Allow that Pages origin in GitLab CORS, or put `/api/v4` behind a same-origin reverse proxy.

Project Pages need a subdirectory base (`VITE_BASE=/typst-doc-repo/`). `.gitlab-ci.yml` sets that from `$CI_PROJECT_NAME`. For a unique Pages domain at the site root, set `VITE_BASE=/`.

### Local copies

Unpublished Markdown and Typst-rule edits are stored in `localStorage` in this browser (snapshot + dirty files, up to 16 workspaces). Returning to the studio restores the last workspace. Opening another repo keeps the previous copy, including unpublished changes. Clearing site data discards them. **Save** is what writes to Git.

## Path to a usable hosted studio

Phases 1–6 are in this repo. Access-controlled GitLab still needs a Power Platform environment (CSP + custom connector + per-user connections). Plan: [`docs/usable-code-app-plan.md`](./docs/usable-code-app-plan.md).

Editor correctness, atomic Save, chrome, and tests are sequenced in [`docs/studio-hardening-plan.md`](./docs/studio-hardening-plan.md). Do that work in the listed PR order; the visual Markdown editor currently rewrites YAML frontmatter, so W1 comes first.

- Phase 0 tenant spike: [`deploy/PHASE0.md`](./deploy/PHASE0.md)
- CSP paste: [`deploy/CSP.md`](./deploy/CSP.md)
- Connector: [`deploy/connectors/gitlab-repository/`](./deploy/connectors/gitlab-repository/)
- Recents schema: [`deploy/SCHEMA.md`](./deploy/SCHEMA.md)
- Unmanaged pack recipe: [`deploy/SOLUTION.md`](./deploy/SOLUTION.md)
- Operator runbook: [`deploy/README.md`](./deploy/README.md)

## Related tools

- [typort](https://github.com/josh-hemphill/typort) — native Typst → Word for publish pipelines that should not run in the browser
- [typst.ts](https://github.com/Myriad-Dreamin/typst.ts) — in-browser compiler/renderer used by the worker
