# Drive Typst Doc Studio to something usable

This is the implementation plan for taking the current client-side studio to a publisher-usable product: **open an access-controlled docs repo, edit Markdown or Typst rules, preview, and save back**, without hosting our own backend.

It assumes Power Platform **Code Apps + Dataverse** are available, GitLab (often self-hosted) is the system of record, and tokens must never appear in share URLs.

## 1. Definition of done

A **publisher** and a **reviewer** who already have GitLab access can do the following without a developer sitting next to them:

1. Open the studio from Power Apps (Entra sign-in).
2. Consent to **their own** GitLab connection (PAT now; OAuth later). A shared maker token is not used.
3. Paste a GitLab or studio URL, or pick a repo they have opened before — including hopping between **several GitLab instances** (gitlab.com, a work self-hosted host, a partner host) without overwriting the other instances’ credentials.
4. See the workspace file tree (`workspace.json`, `docs/*.md`, `typst/rules.blocks.json`).
5. Edit Markdown in WYSIWYG and Typst rules in Blockly; Typst preview renders.
6. **Save** commits dirty files to the connected branch. GitLab 403/404 means that user cannot read/write that project — the app does not bypass forge ACLs.
7. Close the browser, open the app on another machine, and still see **repos they have worked with**.
8. Copy a studio link that contains repo identity only (`w`, `origin`, `project`, `ref`, `root`, `file`). No token.

That is the usable bar. Approvals, PRs, SharePoint publish, and Dataverse-hosted drafts are later.

Local Vite plus the bundled `workspace/` sample remains the developer inner loop. GitLab Pages remains a static host for people **without** Premium licenses, but it does not solve CORS or inherited GitLab permissions.

## 2. What already works

The Vue app on this branch is a real studio, not a mock:

| Piece                                           | Where                           | Status                                         |
| ----------------------------------------------- | ------------------------------- | ---------------------------------------------- |
| Markdown → Typst + Blockly IR → Typst           | `src/domain/`                   | Unit-tested, no WASM                           |
| Typst WASM in a module worker after first paint | `src/engines/typst/`            | Works in Vite / Pages if workers are allowed   |
| Milkdown / Blockly islands                      | `src/components/workspace/`     | Never mounted together                         |
| GitHub Contents/Trees                           | `src/adapters/github-api.ts`    | Browser `fetch`, token in `sessionStorage`     |
| GitLab.com + self-hosted                        | `src/adapters/gitlab-api.ts`    | Tree + get + put; `last_commit_id` concurrency |
| Shareable hash URLs                             | `src/domain/workspace-link.ts`  | Tokens never serialized                        |
| Local dirty snapshots (16)                      | `src/domain/workspace-cache.ts` | Per browser, not per user                      |
| GitLab Pages job                                | `.gitlab-ci.yml`                | Static host only                               |

The store (`src/stores/workspace.ts`) already treats remotes as: persist current → open other → overlay local dirty files on refresh → Save writes only the active workspace.

**Do not rewrite domain or engines.** The gap is the **transport** (browser `fetch` vs Power Platform proxy) and **recents** (`localStorage` vs Dataverse).

## 3. Why it is not usable yet for private GitLab

Self-hosted GitLab almost never sends CORS headers to a Pages origin or `apps.powerapps.com`. The current adapters call `{origin}/api/v4` from the browser. That fails closed for the repos that matter.

GitLab Pages on the same instance helps **trust and share links**. It does not make `/api/v4` same-origin.

Power Platform Code Apps fix the network path: the UI calls generated connector services; Microsoft proxies to GitLab. The browser never talks to GitLab. That is the only no-backend way through CORS.

Permissions are **three layers**, not one:

1. **Code App** — who can open the app (Entra, DLP, Conditional Access, sharing).
2. **Dataverse** — who can see which “repos I worked with” rows (user-owned).
3. **GitLab** — who can read/write the project (project membership).

Dataverse roles must not be treated as GitLab roles. A user who can open the app but cannot `GET` the project gets a GitLab 404/403 and an empty workspace, not a leaked tree.

## 4. Target architecture

```text
                    Entra
                      │
              Power Apps host
                      │
        Vue studio (this repo)
          │           │              │
          │           │              └─ Typst WASM in the browser
          │           │                 (worker, or main-thread fallback)
          │           │
          │           └─ Dataverse (user-owned recents)
          │                generated *Service.ts
          │
          └─ Custom GitLab connector (one definition; one connection per instance per user)
               Microsoft-hosted proxy → {that connection's origin}/api/v4
                 GET  /projects/{id}/repository/tree
                 GET  /projects/{id}/repository/files/{path}
                 PUT  /projects/{id}/repository/files/{path}
```

Runtime modes:

| Mode                             | Git I/O                          | Recents / drafts                        | Who it is for                                 |
| -------------------------------- | -------------------------------- | --------------------------------------- | --------------------------------------------- |
| `standalone` (`pnpm dev`, Pages) | Browser `fetch` + PAT            | `localStorage`                          | Local dev, public repos, CORS-open GitLab.com |
| `hosted` (Code App)              | Connector services, no PAT in UI | Dataverse recents + local dirty overlay | Access-controlled GitLab                      |

A thin `WorkspaceRemote` interface keeps `src/stores/workspace.ts` ignorant of which transport is live.

```text
src/domain/          unchanged compile pipeline
src/engines/         Typst / Blockly / Milkdown
src/adapters/
  gitlab-api.ts      fetch implementation (standalone + tests)
  github-api.ts      fetch implementation (standalone)
  gitlab-connector.ts  wraps generated GitLab *Service (hosted)
  dataverse-recents.ts wraps generated Dataverse *Service (hosted)
  remote-factory.ts    picks fetch vs connector from host context
```

Generated Power Apps files stay under `src/generated/` and are not hand-edited.

## 5. Go / no-go risks (do these first)

These are product-stopping. Spike them in a scratch Code App **before** wiring this repo to Dataverse.

### 5.1 CSP and Typst WASM — highest risk

Code Apps enforce a strict CSP. Defaults historically include `worker-src 'none'` and a tight `script-src`. This app creates a **module worker** and loads **WASM** (`src/engines/typst/typst.worker.ts`).

Required environment CSP (exact values confirmed in the spike):

- `worker-src 'self' blob:` — module workers and blob workers
- `script-src` must allow the app’s own chunks **and** WASM (`'wasm-unsafe-eval'` is commonly required)
- `connect-src` must allow the Power Apps connector proxy (usually already allowed); Typst should not need GitLab in `connect-src` when hosted
- `font-src` / `style-src` for Vuetify / MDI if they load extra origins

**Fallback if workers stay banned:** run Typst on the main thread (same pattern pdf.js uses under Code Apps). Preview may hitch; first paint of the shell must still succeed. Implement this fallback in `src/engines/typst/typst-client.ts` even if the spike succeeds — it is the safety net.

**Go:** SVG preview and PDF export work in a published Code App, or main-thread fallback is acceptably slow for handbook-sized Markdown.

**No-go:** WASM or dynamic `import()` of engine chunks is blocked with no admin CSP change. Then Code Apps cannot host this UI; stay on Pages + CORS/proxy.

### 5.2 Custom connector to self-hosted GitLab

The Independent Publisher GitLab connector is gitlab.com-oriented, API-key, often not shareable, and does not match our three operations cleanly. Self-hosted GitLab needs a **custom connector** whose host is a **connection parameter**, not a single baked origin.

**Go:** from a Code App, list tree / get file / put file against a private project using a **user** PAT, and a second user without project access cannot read it.

**No-go:** the environment DLP blocks custom connectors, or GitLab is unreachable from Power Platform (private network with no gateway). An on-premises data gateway would be a new dependency this plan does not assume.

### 5.3 Per-user connections, and several GitLab instances

A GitLab PAT is bound to **one instance**. A gitlab.com token cannot call `gitlab.corp.example`. Publishers who hop between a work host, gitlab.com, and a partner host therefore need **one connection per origin**, each with its own token.

Do **not** put the instance hostname on every operation of a single shared token (that would send the wrong PAT to the wrong host). Do **not** assume one connector host per Power Platform environment.

| Layer                | How hopping works                                                                                                                                                                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standalone (Phase 1) | `sessionStorage` token **map** keyed by normalized origin. Opening `gitlab.example.com` does not clobber the gitlab.com token.                                                                                                                       |
| Hosted (Phase 4+)    | Same custom connector definition; user (or maker) creates a connection per origin (`gitlabOrigin` + `PRIVATE-TOKEN`). The adapter picks the connection whose origin matches the workspace URL. Missing connection → prompt to add one for that host. |
| Recents              | Cache keys already include the GitLab host (`gitlab:{host}/{project}@…`). The Workspaces menu can list copies from different instances at once.                                                                                                      |

Spike **two origins** in Phase 0, not one. A single-host spike would hide the hopping bug.

Never bind a maker/admin PAT as the runtime connection for everyone.

**Go:** one publisher, two GitLab instances, two PATs, both workspaces openable in one session; two publishers, two GitLab accounts, two different project ACL results.

### 5.4 Licensing and enablement

Every end user needs **Power Apps Premium**. An admin must enable **Power Apps code apps** on the environment. Vue is a supported Code Apps framework.

## 6. What “usable” is _not_

Do not copy `example-powerplatform-document-routing` wholesale. That starter is an approval/SLA/SharePoint product. This studio is an editor.

Out of v1:

- Approval chains, SLA flows, SharePoint PDF library
- Dataverse as the document store (files stay in Git)
- Pull requests / merge requests from the UI
- Shared maker token “so it just works”
- GitHub in the hosted path (standalone GitHub `fetch` can stay)
- Offline mode (Code Apps require network)
- Mobile / Power Apps for Windows

## 7. Phased work

Phases 0–1 can start without a tenant. Phases 2–5 need an environment.

### Phase 0 — Tenant spikes (human + scratch app)

1. Enable Code Apps; confirm Premium licenses for two test users.
2. Publish this app (or a scratch Vue Code App) and confirm Typst: worker path, then main-thread fallback if `worker-src` is still `none`. Record the CSP that made WASM work in `deploy/CSP.md`.
3. `pac connector create` from `deploy/connectors/gitlab-repository/`. Create **two** connections (two origins, two PATs). Call tree/get/put on both.
4. Confirm DLP allows Dataverse + that custom connector; allow **each** GitLab host.
5. Two-user ACL test on one private project.

In-repo artifacts for this spike: connector OpenAPI, CSP checklist, Typst worker + main-thread engine. The tenant publish step still needs an environment.

Exit: written spike notes (CSP directives, connector API id, **two** connection names/origins, pagination header behavior).

### Phase 1 — Adapter seam in this repo (no Power Platform)

Goal: the store talks to an interface, not `createGitlabApi` directly. Standalone behavior unchanged.

Add:

```ts
export interface WorkspaceRemote {
	listWorkspaceFiles: (ref: GitlabWorkspaceRef | GithubWorkspaceRef) => Promise<Array<{ path: string; sha: string }>>;
	readFile: (ref: WorkspaceRef, path: string) => Promise<{ path: string; sha: string; content: string }>;
	writeFile: (ref: WorkspaceRef, input: {
		path: string;
		content: string;
		message: string;
		sha?: string;
		branch: string;
	}) => Promise<{ path: string; sha: string }>;
}
```

- Keep `createGitlabApi` / `createGithubApi` as the fetch implementations of `WorkspaceRemote`.
- `loadGitlabWorkspace` / Save use the injected remote.
- Connector pagination: **do not rely on `x-next-page`**. Custom connectors often drop response headers. Page with `per_page=100` and continue while a page returns 100 items (same cap as `MAX_GITLAB_TREE_PAGES`). Put that policy in the fetch client too so both transports share tests.
- GitLab tokens are a **per-origin map** (legacy single-key token is a fallback until the first origin-specific save).
- Add `src/engines/typst/typst-runtime.ts` plus a client fallback: if `new Worker(...)` throws / CSP violation, compile on the main thread after idle.
- Feature flag `runtime.kind: 'standalone' | 'hosted'` from `getContext()` with a short timeout — **no role matrix** yet. Missing Power Apps SDK → standalone so `pnpm dev` stays green.

Tests: gitlab-api pagination by page length; two origins keep separate tokens; remote interface fake for load/Save; Typst client degrades when `Worker` construction fails.

### Phase 2 — Code App packaging

- `pac code init` / `pa app init` in this repo (`power.config.json`).
- Build still Vite 8; `base` from Power Apps host, not GitLab Pages `VITE_BASE`, when hosted.
- `pnpm` stays; document that PAC samples assume npm — wrap with `corepack pnpm`.
- Hash router stays (`createWebHashHistory`). Code Apps are not a rewrite-capable static host.
- `pnpm power:push` script after `pnpm build`.
- Keep Pages CI on `main` for the standalone artifact.

Do not add `@microsoft/power-apps` calls on the sample-workspace path in a way that breaks `pnpm dev` without a PAC auth profile. Host context must time out to standalone.

### Phase 3 — Dataverse “repos I have worked with”

One user-owned table. No document body, no file columns.

Logical names below omit the publisher prefix (apply prefix at provision time, e.g. `tds`).

**Table** `workspacerecent` (user-owned)

| Column         | Type                        | Purpose                                                     |
| -------------- | --------------------------- | ----------------------------------------------------------- |
| `name`         | string, primary             | Display title from `workspace.json`                         |
| `sourcekey`    | string, required            | Same as `workspaceSourceKey()`; alternate key **per owner** |
| `provider`     | choice `github` \| `gitlab` | Filter / icon                                               |
| `origin`       | string                      | GitLab origin; empty for GitHub                             |
| `projectpath`  | string                      | `group/sub/project` or `owner/repo`                         |
| `branch`       | string                      | Git ref                                                     |
| `rootpath`     | string                      | Directory that contains `workspace.json`                    |
| `lastfilepath` | string                      | Last open file                                              |
| `lastopenedon` | datetime                    | Sort                                                        |

Privileges: **user-level** create/read/write/delete for a single “Typst Doc Studio User” role. No org-wide read. Sharing a recent-row is optional later; v1 recents are private to the opener.

Behavior:

- On successful remote open (hosted): upsert by `sourcekey`.
- Workspaces menu: Dataverse list when hosted, else `localStorage` cache.
- Dirty files **stay in `localStorage`** (same 16-cap cache). Dataverse is not a draft store in v1. Cross-machine recents reopen **from Git**, then overlay this browser’s dirty copy if present.
- Hash query still wins on boot (`#/?w=gitlab&…`). After open, upsert the recent row.

Provision like the document-routing starter **only in miniature**: `deploy/connections.example.json`, a 20-line schema module, `pnpm provision` that writes table plan + security role. No flows.

### Phase 4 — GitLab custom connector

Check the connector into `deploy/connectors/gitlab-repository/` (`apiDefinition.swagger.json`, `apiProperties.json`, icon). Create/update with `pac connector create`.

**Host:** connection parameter `gitlabOriginHost` (hostname, e.g. `gitlab.example.com`). One connection = one instance = one PAT. Users who hop instances create another connection from the same connector. If PAC cannot parameterize host, ship one connector _definition_ and still create multiple connections with different `host` overrides — do not bake a single origin into the environment.

**Auth:** API key header `PRIVATE-TOKEN`. Per-user, per-instance. Do not mark the connection as “embedded / shared with app users” in a way that reuses a maker token.

**Operations** (names should match generated service methods we wrap):

| Operation  | HTTP                                                           | Notes                                                                                        |
| ---------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `ListTree` | `GET /api/v4/projects/{projectId}/repository/tree`             | Query: `ref`, `path`, `recursive=true`, `per_page`, `page`. `projectId` is URL-encoded path. |
| `GetFile`  | `GET /api/v4/projects/{projectId}/repository/files/{filePath}` | Query: `ref`. Response `content` + `encoding=base64` + `last_commit_id`.                     |
| `PutFile`  | `PUT /api/v4/projects/{projectId}/repository/files/{filePath}` | Body: `branch`, `content`, `encoding=base64`, `commit_message`, `last_commit_id`.            |
| `PostFile` | `POST` same path                                               | Create when there is no SHA (new file).                                                      |

Limits to design for:

- Custom connector payload size — keep workspace files text-only (already skip binaries in `gitlab-workspace.ts`).
- GitLab IP throttle **100 req/min**. Tree listing + one GET per file is already N+1. For usable handbooks (~tens of files) it is fine. If a workspace is huge, add a later “bundle” operation (single archive) — not v1.
- Connector paging: ignore GitLab `x-next-page`; the adapter loops `page`.

`src/adapters/gitlab-connector.ts` maps generated services onto `WorkspaceRemote` and reuses `decodeUtf8Base64` / `encodeUtf8Base64`.

GitHub hosted path is **not** in v1. Standalone GitHub `fetch` remains for public/CORS-friendly github.com.

### Phase 5 — Hosted UX (the usable product)

`ConnectRepoDialog.vue`:

- Hosted: hide PAT fields; show “GitLab connection” status + retry consent.
- Always: paste forge URL or studio URL (already works).
- Origin field: always visible; switching origin selects that instance’s connection or token. Do not assume a single default host for every workspace.

`AppShell.vue`:

- Workspaces menu from Dataverse when hosted.
- Copy link unchanged.
- Save unchanged semantically; errors must say “GitLab denied this account” vs “connector not connected” vs “CSP/Typst”.

Boot:

1. Hash query remote → open.
2. Else latest Dataverse recent (hosted) or latest local cache.
3. Else sample (standalone only). In hosted mode, sample is optional; prefer an empty “connect a repo” screen so publishers do not think the sample is their handbook.

Identity chip: Entra display name from `getContext()`. No admin persona switcher.

### Phase 6 — Package, document, harden

- Unmanaged solution: Code App + custom connector + Dataverse table + security role + connection reference.
- `deploy/README.md`: enable Code Apps, DLP, CSP paste, create per-user GitLab connection, share the app.
- README: two hosts (Pages vs Code App) and when to use which.
- `pnpm check` still covers domain + fetch adapters. Connector wrapper tested with a fake generated service.
- Bundle budget: shell still excludes Typst/Blockly/Milkdown. If Code Apps CSP blocks `manualChunks` / dynamic import, collapse engines into fewer files rather than putting WASM in the eager shell.

## 8. File-level map (this repo)

| Change                                  | Files                                                                                |
| --------------------------------------- | ------------------------------------------------------------------------------------ |
| Remote interface + pagination-by-length | `src/adapters/gitlab-api.ts`, tests; new `src/adapters/workspace-remote.ts`          |
| Inject remote into loaders/store        | `src/adapters/gitlab-workspace.ts`, `github-workspace.ts`, `src/stores/workspace.ts` |
| Typst main-thread fallback              | `src/engines/typst/typst-client.ts`, worker module exportable on main                |
| Host vs standalone                      | `src/config/runtime-config.ts`, thin identity store                                  |
| Connector wrapper                       | `src/adapters/gitlab-connector.ts` + `src/generated/services/*` (PAC)                |
| Dataverse recents                       | `src/adapters/dataverse-recents.ts`, store boot/menu                                 |
| Connect dialog                          | `src/components/ConnectRepoDialog.vue`                                               |
| Connector artifacts                     | `deploy/connectors/gitlab-repository/`                                               |
| Phase 0 spike                           | `deploy/PHASE0.md`, `deploy/CSP.md`                                                  |
| Per-origin GitLab tokens                | `src/domain/gitlab-credentials.ts`                                                   |
| Schema / connections                    | `deploy/connections.example.json`, `deploy/SCHEMA.md`                                |
| Unmanaged pack recipe                   | `src/provisioning/solution-pack.ts`, `deploy/SOLUTION.md`                            |
| CSP / admin                             | `deploy/CSP.md`, `deploy/README.md`                                                  |
| PAC                                     | `power.config.json`, package scripts                                                 |

Unchanged on purpose: `src/domain/markdown-to-typst.ts`, `compose-typst-document.ts`, `blockly-program-codec.ts`, Milkdown/Blockly Vue islands, hash router, share URL encoding.

## 9. Admin checklist (cannot be done in this repo alone)

- [ ] Environment has Code Apps enabled (admin center → Features).
- [ ] Test users have Power Apps Premium.
- [ ] DLP: Dataverse + custom GitLab connector allowed together; GitLab host is not in a blocked group.
- [ ] GitLab is reachable from Power Platform (public HTTPS). No assumed on-prem gateway.
- [ ] CSP directives from the Phase 0 spike applied (`worker-src`, WASM).
- [ ] Custom connector imported; **users** create their own `PRIVATE-TOKEN` connections (`read_repository` + `write_repository`) **per GitLab instance they use**.
- [ ] Two-origin hop: same user opens a workspace on gitlab.com and on the self-hosted host without mixing tokens.
- [ ] Two-user ACL test: member can Save; non-member cannot list the tree.
- [ ] App shared with the publisher group (canvas-style sharing limits apply).

## 10. Verification

**Standalone (CI, no tenant):** `corepack pnpm check`, `pnpm build`, `pnpm check:bundle`. Existing GitLab/GitHub adapter tests plus new remote-interface tests.

**Hosted (manual, two users):**

1. User A opens `#/?w=gitlab&origin=…&project=…&ref=…&root=workspace`, edits a `.md`, Save, sees the commit in GitLab as User A.
2. User B without project access opens the same link → GitLab error, no file contents.
3. User A on a second browser: recents list shows the project; dirty unsaved files from the first browser are **not** there (expected in v1).
4. Typst preview produces SVG; Export PDF downloads.
5. Copy link round-trips through `parseWorkspaceInput`.

## 11. What to implement next

Editor/publish defects that do not wait on a tenant (frontmatter corruption, silent rule fallback, multi-commit Save, unused confirm dialog, chrome, tests) are sequenced in [`studio-hardening-plan.md`](./studio-hardening-plan.md). Start there with W1.

Phases 1–6 of this Code App plan are in-repo. Remaining hosted work is tenant-side:

1. Phase 0 live spike: CSP + Typst WASM, custom GitLab connector, two origins, two-user ACL. Paste real directive strings into `deploy/CSP.md`.
2. `pa app add data-source` for Dataverse recents and the GitLab connector (generated clients stay stubs until then).
3. Create the unmanaged solution in the environment, then `pac solution export` (commands in `deploy/SOLUTION.md`). Do not treat `deploy/generated/` metadata as an importable zip until that export exists.

The hosted GitLab transport is `src/adapters/gitlab-connector.ts` via `src/adapters/remote-factory.ts`. PAT fields are hidden in the Code App. GitHub remotes stay standalone-only. `POWER_APPS_COLLAPSE_ENGINES=1` collapses engine JS if CSP blocks dynamic import.
