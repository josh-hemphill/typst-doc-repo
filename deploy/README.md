# Deploy — Code Apps operator runbook

Miniature maker wiring for Typst Doc Studio. Files stay in GitLab. Dataverse only stores **repos this user has opened**. There are no flows, SharePoint lists, or extra personas.

| Host                                      | Use when                                                | Git I/O                | Recents                                         | Tokens                                                           |
| ----------------------------------------- | ------------------------------------------------------- | ---------------------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| **Standalone** (`pnpm dev`, GitLab Pages) | Local development, public repos, GitLab that sends CORS | Browser `fetch` + PAT  | `localStorage` (this browser)                   | `sessionStorage` per GitLab origin                               |
| **Code App** (Power Apps)                 | Private / self-hosted GitLab, Entra sign-in             | Custom connector proxy | Dataverse user-owned rows + local dirty overlay | Per-user Power Platform connection. Never in the UI or share URL |

Pages does **not** inherit GitLab project ACLs. The Code App does not either — GitLab membership still decides Save. The app only supplies Entra login, a per-origin connection, and a recents list.

## Quick path

```bash
cp deploy/connections.example.json deploy/connections.json
# Optional: change publisher.prefix / optionValuePrefix if tds is taken
cp power.config.example.json power.config.json
# Or: pnpm power:init   (needs PAC auth + environment id)

pnpm provision                 # writes SCHEMA.md, SECURITY_ROLES.md, SOLUTION.md
POWER_APPS=1 pnpm build        # Code App asset base ./  (do not use for GitLab Pages)
pnpm power:push                # build with POWER_APPS=1, then pa app push
```

Pages CI keeps using `pnpm build` with `VITE_BASE`. The Power Apps Vite plugin is **off** unless `POWER_APPS=1`.

## 1. Enable the environment

- [ ] Admin center → Environment → Settings → Features → **Power Apps code apps**.
- [ ] Test users have **Power Apps Premium**.
- [ ] DLP: Dataverse and this custom GitLab connector in the same business group. Each GitLab host the publishers use must be allowed (not blocked).
- [ ] GitLab is reachable from Power Platform over public HTTPS. This plan does not assume an on-premises data gateway.

## 2. CSP for Typst

Paste the working directives from [`CSP.md`](./CSP.md) (admin path names vary: Security → Content Security Policy / `PowerApps_CSPConfigCodeApps`).

Minimum to try:

```text
worker-src 'self' blob:
script-src 'self' 'wasm-unsafe-eval'
connect-src 'self' https://*.azure-apim.net https://*.dynamics.com https://*.powerapps.com
```

Do **not** add GitLab origins to `connect-src` for the Code App. Hosted Git I/O uses the connector proxy.

If dynamic `import()` of engine chunks is blocked after that, rebuild with `POWER_APPS_COLLAPSE_ENGINES=1` (`pnpm power:push:csp`). WASM still loads as an asset, not in the eager shell.

## 3. Custom GitLab connector

Import [`connectors/gitlab-repository/`](./connectors/gitlab-repository/):

```bash
pac connector create \
  --api-definition-file deploy/connectors/gitlab-repository/apiDefinition.swagger.json \
  --api-properties-file deploy/connectors/gitlab-repository/apiProperties.json
```

Users create **one connection per GitLab origin** (`gitlabOriginHost` + `PRIVATE-TOKEN` with `read_repository` and `write_repository`). A gitlab.com PAT cannot call a self-hosted host.

Do **not** bind a maker/admin PAT as the runtime connection for everyone. Do not mark the connection as embedded / shared with app users in a way that reuses that token.

Then, after `pnpm power:init`:

```bash
pnpm exec pa app add data-source --connector <gitlab-connector>
```

That overwrites `src/generated/services/GitlabRepositoryService.ts`. Set `VITE_GITLAB_CONNECTOR_HOST` to that hostname (see `.env.example`), or register extra clients in `src/config/gitlab-connector-bindings.ts`.

## 4. Dataverse recents

Create `{prefix}_workspacerecent` as **user-owned** with the columns in [`SCHEMA.md`](./SCHEMA.md). Assign **Typst Doc Studio User** ([`SECURITY_ROLES.md`](./SECURITY_ROLES.md)) — user-level CRUD, not org-wide read.

```bash
pnpm exec pa app add data-source --connector dataverse --table tds_workspacerecent
```

That overwrites `src/generated/services/WorkspaceRecentService.ts`. Until that exists, hosted recents are a no-op list. Dirty Markdown/Typst drafts stay in `localStorage`.

## 5. Share the app

Share the Code App with the publisher group (canvas-style sharing limits apply). Recents rows are user-owned, so User A never sees User B’s list. GitLab 403/404 still means that account cannot read the project.

## 6. Unmanaged solution pack

[`SOLUTION.md`](./SOLUTION.md) is the packing recipe: Code App + custom connector + recents table + security role + one connection-reference **template** per GitLab origin.

```bash
pnpm provision    # regenerates SCHEMA.md, SECURITY_ROLES.md, SOLUTION.md, deploy/generated/
```

`deploy/generated/` is gitignored. It holds YAML metadata, a copy of the connector OpenAPI, and connection-reference JSON **without tokens**. A complete importable `.zip` only exists after you create those components in the environment and export:

```bash
pac solution export --name TypstDocStudio --path deploy/generated/TypstDocStudio.zip --managed false
```

## Files

| Path                            | Purpose                                         |
| ------------------------------- | ----------------------------------------------- |
| `connections.example.json`      | Publisher, solution, GitLab instance list       |
| `connections.json`              | Your real profile (**gitignored**)              |
| `SCHEMA.md`                     | One user-owned `workspacerecent` table          |
| `SECURITY_ROLES.md`             | One role: Typst Doc Studio User                 |
| `SOLUTION.md`                   | Unmanaged pack recipe                           |
| `generated/`                    | PAC/solution output (**gitignored**)            |
| `connectors/gitlab-repository/` | Custom connector OpenAPI                        |
| `PHASE0.md` / `CSP.md`          | Tenant spike + CSP paste                        |
| `../power.config.example.json`  | Copy to `power.config.json` before `pa app run` |

## Code App scripts

PAC samples assume npm. This repo wraps `pnpm exec pa`:

| Script                | What it does                                                     |
| --------------------- | ---------------------------------------------------------------- |
| `pnpm power:init`     | `pa app init` — writes `power.config.json`                       |
| `pnpm power:run`      | `POWER_APPS=1 pa app run` — Vite plugin + play URL               |
| `pnpm power:push`     | `POWER_APPS=1 pnpm build && pa app push`                         |
| `pnpm power:push:csp` | Same push, engines collapsed if CSP blocks dynamic `import()`    |
| `pnpm provision`      | Writes SCHEMA, roles, SOLUTION, and `deploy/generated/` metadata |

Do not import the Power Apps SDK on localhost. Host detection uses `powerapps.com` / `powerplatform.com` / Dynamics, or `VITE_POWER_APPS_HOST=1`.
