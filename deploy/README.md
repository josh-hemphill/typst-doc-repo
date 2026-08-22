# Deploy scaffolding — Code Apps + Dataverse recents

Miniature maker wiring for Typst Doc Studio. Files stay in GitLab. Dataverse only stores **repos this user has opened**. There are no flows, SharePoint lists, or extra personas.

## Quick path

```bash
cp deploy/connections.example.json deploy/connections.json
# Optional: change publisher.prefix / optionValuePrefix if tds is taken
cp power.config.example.json power.config.json
# Or: pnpm power:init   (needs PAC auth + environment id)

pnpm provision                 # writes deploy/SCHEMA.md and deploy/SECURITY_ROLES.md
POWER_APPS=1 pnpm build        # Code App asset base ./  (do not use for GitLab Pages)
pnpm power:push                # build with POWER_APPS=1, then pa app push
```

Pages CI keeps using `pnpm build` with `VITE_BASE`. The Power Apps Vite plugin is **off** unless `POWER_APPS=1`.

## Files

| Path                            | Purpose                                         |
| -------------------------------- | ----------------------------------------------- |
| `connections.example.json`      | Publisher, solution, GitLab instance list       |
| `connections.json`              | Your real profile (**gitignored**)              |
| `SCHEMA.md`                     | One user-owned `workspacerecent` table          |
| `SECURITY_ROLES.md`             | One role: Typst Doc Studio User                 |
| `generated/`                    | Future PAC/solution output (**gitignored**)     |
| `connectors/gitlab-repository/` | Custom connector (Phase 0/4)                    |
| `PHASE0.md` / `CSP.md`          | Tenant spike checklist                          |
| `../power.config.example.json`  | Copy to `power.config.json` before `pa app run` |

## Dataverse

Create `{prefix}_workspacerecent` as **user-owned** with the columns in [`SCHEMA.md`](./SCHEMA.md). Assign **Typst Doc Studio User** (user-level CRUD) to people who should open the app.

Then, after `pnpm power:init`:

```bash
pnpm exec pa app add data-source --connector dataverse --table tds_workspacerecent
```

That overwrites `src/generated/services/WorkspaceRecentService.ts`. Until that exists, hosted recents are a no-op list.

Dirty Markdown/Typst drafts stay in `localStorage`. Recents reopen from Git, then overlay this browser’s dirty copy if present.

## GitLab custom connector

Import [`connectors/gitlab-repository/`](./connectors/gitlab-repository/) with `pac connector create`. Users create **one connection per GitLab origin** (`gitlabOriginHost` + `PRIVATE-TOKEN`). Then:

```bash
pnpm exec pa app add data-source --connector <gitlab-connector>
```

That overwrites `src/generated/services/GitlabRepositoryService.ts`. Set `VITE_GITLAB_CONNECTOR_HOST` to that hostname (see `.env.example`), or register extra clients in `src/config/gitlab-connector-bindings.ts`. Do not bind one connection to every host.

In the hosted Code App, PAT fields are hidden. Switching the instance URL selects that host’s connection. Retry re-reads bindings; it cannot open Power Platform consent. GitHub remotes stay standalone-only.

## Code App scripts

PAC samples assume npm. This repo wraps `pnpm exec pa`:

| Script            | What it does                                       |
| ----------------- | -------------------------------------------------- |
| `pnpm power:init` | `pa app init` — writes `power.config.json`         |
| `pnpm power:run`  | `POWER_APPS=1 pa app run` — Vite plugin + play URL |
| `pnpm power:push` | `POWER_APPS=1 pnpm build && pa app push`           |

Do not import the Power Apps SDK on localhost. Host detection uses `powerapps.com` / `powerplatform.com` / Dynamics, or `VITE_POWER_APPS_HOST=1`.
