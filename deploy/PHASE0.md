# Phase 0 spike — Code Apps CSP + multi-instance GitLab

This is the tenant checklist that unblocks hosting the studio. In-repo pieces already land in Phase 1 (Typst worker + main-thread fallback, `WorkspaceRemote`, per-origin tokens). The steps below need a Power Platform environment.

## 1. Environment

- [ ] Enable **Power Apps code apps** (admin center → Environment → Settings → Features).
- [ ] Two test users have **Power Apps Premium**.
- [ ] DLP allows Dataverse and a custom connector in the same business group.

## 2. Typst CSP (highest risk)

Publish this app, or a scratch Vue Code App that calls `startTypstEngineInBackground()` and compiles the sample document.

1. Leave CSP enforcement on, turn **reporting** on first if you can.
2. Confirm the shell chip: **Typst ready** (worker) or **Typst ready (main thread)** (fallback).
3. Export PDF once.

Record the working directives in [`CSP.md`](./CSP.md). Minimum to try, in order:

1. `worker-src 'self' blob:`
2. WASM: `'wasm-unsafe-eval'` on `script-src` (name may vary in the admin UI)
3. Keep `connect-src` on Power Apps / Dataverse / connector proxy only. Typst must not need the GitLab origin in `connect-src`.

**Go:** SVG + PDF work (worker or main thread).
**No-go:** WASM or engine `import()` is blocked with no admin CSP change.

## 3. GitLab connector — two instances

The connector definition is [`connectors/gitlab-repository/`](./connectors/gitlab-repository/). Host is a **connection parameter**. One connection = one GitLab instance = one PAT.

```bash
pac auth create --environment <env-url>
pac connector create \
  --api-definition-file deploy/connectors/gitlab-repository/apiDefinition.swagger.json \
  --api-properties-file deploy/connectors/gitlab-repository/apiProperties.json \
  --solution-unique-name <solution>
```

Then create **two** connections as the same test user:

| Connection name | Host parameter                       | Token               |
| --------------- | ------------------------------------ | ------------------- |
| GitLab.com      | `gitlab.com`                         | gitlab.com PAT      |
| GitLab work     | `gitlab.example.com` (your instance) | that instance’s PAT |

Call `ListTree` / `GetFile` / `PutFile` against a project on each host. Confirm:

- The work PAT cannot read gitlab.com private projects, and vice versa.
- Pagination: a tree larger than 100 entries still completes. Custom connectors often drop `x-next-page`; the studio pages by page length (`GITLAB_TREE_PER_PAGE`).

**Go:** both origins work with separate tokens.
**No-go:** DLP blocks the connector, or GitLab is unreachable from Power Platform (no on-prem gateway in this plan).

## 4. Inherited permissions (two users)

On one private project:

- [ ] User A (member) lists the tree and Saves a Markdown file. The commit author is User A.
- [ ] User B (not a member) gets 404/403 and no file contents.

Do not bind a maker PAT as the app’s shared runtime connection.

## 5. Notes to paste back into the repo

After the spike, update `CSP.md` with the exact admin-center directive strings and add the connector API id / connection names here:

```text
connector-api-id:
connection-gitlab-com:
connection-gitlab-work:
worker-src:
script-src:
```
