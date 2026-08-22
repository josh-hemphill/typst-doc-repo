# Studio hardening plan

This is the implementation plan for every defect and UX gap found in the persona/workflow analysis, UI review, code review, and desktop walkthrough. It is the companion to [`usable-code-app-plan.md`](./usable-code-app-plan.md), which remains the hosted GitLab/Code Apps transport plan. This document owns **editor correctness, publish safety, chrome, tests, and how those land with the hosted path**.

**Status vs `main` (after merge):** W1–W5, most of W3 (atomic `writeCommit`), and W8 remain open. Hosted GitLab transport (`src/adapters/remote-factory.ts`, `src/adapters/gitlab-connector.ts`) and hiding PAT fields in the Code App **already landed on `main`**. W6 and W7 below still describe that work as future; they need a follow-up rewrite against the current tree (connection-status copy, validation, `CreateCommit`, Dataverse `getAll`, boot-from-cache). Do not implement those sections as written.

**Definition of done:** a writer can edit Markdown without losing frontmatter, a publisher can change Typst rules without silent fallback, Save is one atomic commit with a review step, private GitLab works in hosted mode, and the high-risk flows have automated tests.

## Scope

In scope: standalone Vite/Pages and hosted Code App desktop studio.

Out of v1 (do not implement here; keep documenting):

- Mobile / Power Apps for Windows layout
- Pull requests / merge requests from the UI
- Dataverse as a draft or document store
- Browser Word export (`typort` stays native)
- Shared maker GitLab token
- Offline mode

Mobile findings stay deferred even if the shell already has `mdAndUp` breakpoints.

## Principles

- Markdown body and Typst rules stay separate sources of truth. The visual Markdown editor must not rewrite YAML or generated Typst.
- Tokens never appear in share URLs. Hosted mode never asks for a PAT in the UI.
- Prefer one Git commit per Save. Partial remote publishes are a defect, not a fallback to keep.
- Fail visibly. Silent defaults, empty `catch`, and toast-only validation are not acceptable on publish paths.
- Domain stays pure TypeScript. WASM, Milkdown, Blockly, and Power Apps generated clients stay behind adapters/islands.
- Do not rewrite the compile pipeline (`markdown-to-typst`, `typst-from-program`, `compose-typst-document`) except to add diagnostics.

## Sequencing

Workstreams are independently reviewable PRs, but later ones assume earlier correctness.

```text
W1 Editor integrity ──► W2 Rules safety ──► W3 Atomic Save
        │                      │                   │
        └──────────► W4 Publish UX chrome ◄────────┘
                           │
                           ├── W5 File tree & loading
                           ├── W6 Connect dialog
                           └── W7 Hosted GitLab (overlaps usable-code-app-plan Phases 4–5)
                                      │
                                      ▼
                           W8 Store split, tests, a11y
```

Do **W1 before anything else**. Visual editing currently corrupts frontmatter, so Save and preview are unsafe.

---

## W1 — Markdown editor integrity

**Problem.** Crepe/Milkdown is given the whole Markdown file, including YAML. CommonMark treats `---` as a thematic break, so a heading edit emits `***` / extra dashes. `parseMarkdownFrontmatter` then misses title/author/date and preview becomes `Untitled`. The Crepe instance also ignores later `modelValue` changes, so a remote refresh or same-path hop can show stale body.

**User impact.** Writer/reviewer primary path silently destroys metadata and can overwrite the wrong document.

### Design

Split the document at the editor boundary. Never mount YAML fences inside ProseMirror.

1. Add `serializeMarkdownDocument({ frontmatter, body })` next to `parseMarkdownFrontmatter` in `src/domain/markdown-frontmatter.ts`. Preserve unknown keys, comment-free `key: value` maps, and a trailing newline. Round-trip:

   ```text
   ---
   title: Release notes
   author: Docs team
   date: 2026-08-21
   extra: kept
   ---

   # Body
   ```

2. Change `MarkdownWysiwygEditor` to take **body only** for Crepe `defaultValue`. Keep frontmatter in a small structured form above the visual editor (`title`, `author`, `date`). Extra keys stay in an `extraFrontmatter` map, visible in source mode, not as WYSIWYG paragraphs.

3. On Crepe `markdownUpdated` or field change, emit the **assembled** document via `serializeMarkdownDocument`. Source toggle shows the assembled file, not the body alone.

4. External store updates (remote merge, workspace hop with the same relative path):

   - Remount when `workspaceCacheKey(source) + activePath` changes (`:key` on the island in `WorkspaceView.vue`).
   - If the path is unchanged but `modelValue` differs from the last emitted value, call Milkdown `replaceAll` on `crepe.editor` (Crepe exposes `getMarkdown` / `editor`, not `setMarkdown`). Ignore echo updates from our own emit.

5. If Crepe fails to load, source mode already works; it must still serialize frontmatter + body.

6. Treat missing `---` as “no frontmatter”: visual fields empty, body is the whole file. Do not invent a fence until the user fills a metadata field.

### Files

- `src/domain/markdown-frontmatter.ts` (+ tests)
- `src/components/workspace/MarkdownWysiwygEditor.vue`
- `src/views/WorkspaceView.vue` (key + optional metadata slot, or keep metadata inside the island)
- `src/domain/compose-typst-document.test.ts` only if serialization helpers are reused

### Tests

- `parse` + `serialize` round-trip, including extra keys and quoted values.
- Visual-edit regression: body-only Crepe input; assembled output still has exact `---` fences; `composeTypstDocument` title stays `Release notes` after a heading change. Prefer a Vue Test Utils mount with a Crepe stub that appends to body, plus a pure helper test that does not need WASM.
- Store merge while the same path is open updates source mode and, after `replaceAll`, visual body.
- `:key` includes workspace identity so `docs/a.md` in repo A is not reused for repo B.

### Acceptance

- Sample `docs/release-notes.md`: edit “Preview engine” in visual mode → preview title remains **Release notes**, source still starts with `---`.
- Filling title/author/date in the metadata fields updates preview `#let doc-title` etc.
- Hopping GitHub repos that share `docs/a.md` shows the newly opened file, not the previous body.

---

## W2 — Typst rules safety

**Problem.** Invalid `rules.blocks.json` is replaced with `createDefaultTypstRuleProgram()` in a computed with an empty `catch`. Preview looks fine; the next Blockly edit + Save overwrites official formatting. Blockly `onWorkspaceChange` also swallows every decode error, so a real schema failure looks like an incomplete drag.

**User impact.** Publisher can destroy the committed rule program without a warning.

### Design

1. Replace the silent computed fallback with an explicit result:

   ```ts
   { program: TypstRuleProgram | null, error: string | null, usedDefault: boolean }
   ```

   Empty file → default program **and** a visible “No rules file yet; using defaults until you Save” info (sample already has a file, so this is mainly new workspaces).

   Parse error → `program: null`, keep the raw file bytes, **do not** write defaults on Save.

2. `WorkspaceView` / `TypstBlocklyEditor`: blocking error alert, Blockly unmounted (or mounted read-only empty), primary actions: **Fix in source** (textarea of the JSON) and **Reset to default program** (uses the existing confirm dialog).

3. `updateRuleProgram` must not run while `error` is set, except after an explicit reset.

4. Blockly: ignore only incomplete graphs (missing `typst_program` stack, missing required fields while dragging). After 400ms debounce, if `programFromBlockly` still throws, show `loadError`-style alert with the message. Do not `as never` new Blockly surfaces if a small typed wrapper can be added in this PR.

5. Generated `typst/rules.typ`: keep generating from a **valid** program only. Hide it from the default file tree (W5). The “Generated Typst” switch remains the read-only view.

### Files

- `src/stores/workspace.ts` (`ruleProgram` / new `ruleProgramState`)
- `src/components/workspace/TypstBlocklyEditor.vue`
- `src/views/WorkspaceView.vue`
- `src/domain/typst-rule-program.ts` only if a `safeParse` helper is cleaner than try/catch in the store
- `src/stores/workspace.test.ts`

### Tests

- Malformed JSON: `ruleProgramState.error` set, `dirtyPaths` unchanged, `saveRemote` either skips rules files or throws a dedicated error until reset.
- Reset confirm writes default program + generated Typst and clears the error.
- Blockly incomplete drag does not emit; persistent invalid workspace surfaces a message (stub Blockly save to throw).

### Acceptance

- Opening a repo with broken `rules.blocks.json` shows an error, not US Letter defaults.
- Save is disabled or clearly blocked for rules until Fix/Reset.
- After Reset, preview matches the sample default program.

---

## W3 — Atomic Save and remote reliability

**Problem.** `writeDirtyWorkspaceFiles` commits **one Git commit per dirty file**. A later 409/network failure leaves earlier files on the branch while the store keeps every path dirty. Count includes skipped paths. Loads are sequential N+1 with no size cap. 429/503 are not retried. GitHub truncated trees fail closed with no recovery. GitLab/GitHub errors are raw status strings.

**User impact.** Half-published Markdown/rules pairs; large repos freeze the tab; writers cannot tell ACL vs CORS vs connector failure.

### Design

#### 3.1 Remote contract

Extend `WorkspaceRemote<TRef>`:

```ts
writeCommit?: (ref: TRef, input: {
  branch: string
  message: string
  files: Array<{ path: string; content: string; sha?: string }>
}) => Promise<{ commitSha: string; files: Array<{ path: string; sha: string }> }>
```

Keep `writeFile` for single-file adapters and tests.

`writeDirtyWorkspaceFiles`:

1. Drop missing dirty paths; do not count them.
2. If `writeCommit` exists and `changed.length > 0`, one call, one commit message: `Update N files from Typst Doc Studio` (or `Update {path}` when N=1).
3. On success, apply returned SHAs, clear only those dirty paths.
4. **No sequential fallback** for multi-file Save in production adapters. If `writeCommit` is missing in a fake test remote, sequential write is allowed only in tests.

#### 3.2 GitLab

`POST /projects/:id/repository/commits`:

```json
{
  "branch": "docs-review",
  "commit_message": "Update 2 files from Typst Doc Studio",
  "actions": [
    { "action": "update", "file_path": "workspace/docs/a.md", "content": "...", "encoding": "base64", "last_commit_id": "<sha>" },
    { "action": "create", "file_path": "workspace/docs/new.md", "content": "...", "encoding": "base64" }
  ]
}
```

`action` is `create` when `sha` is missing, else `update`. Use the new commit id as the optimistic SHA for every written file (GitLab `last_commit_id` semantics).

Add the same operation to `deploy/connectors/gitlab-repository/apiDefinition.swagger.json` as `CreateCommit` (Phase 4 connector must include it; otherwise hosted Save cannot be atomic).

#### 3.3 GitHub (standalone only)

Git Data API, not Contents-per-file:

1. `GET /repos/.../git/ref/heads/{branch}`
2. `GET /repos/.../git/commits/{sha}`
3. `POST /repos/.../git/trees` with `base_tree` + blobs (`mode: 100644`, `type: blob`, `content` utf-8)
4. `POST /repos/.../git/commits` with parent
5. `PATCH /repos/.../git/refs/heads/{branch}` with `sha` and `force: false`

Return blob SHAs from the created tree. Fast-forward failure → conflict error (see 3.6).

#### 3.4 Load guardrails

Named constants (not magic numbers):

| Constant | Value | Behavior |
| --- | --- | --- |
| `MAX_WORKSPACE_FILES` | 200 | Fail with “workspace too large; raise the root or split the repo” |
| `MAX_WORKSPACE_FILE_BYTES` | 512 KiB | Skip/fail that file with path in the message |
| `MAX_WORKSPACE_BYTES` | 8 MiB | Fail closed |
| `REMOTE_READ_CONCURRENCY` | 6 | `Promise` pool in `loadWorkspaceFromRemote` |

GitHub `truncated: true`: retry a non-recursive tree of `rootPath` only; if still truncated, throw the smaller-directory error. Do not load the whole repo.

#### 3.5 Retry

Shared `fetchJsonWithRetry` in `src/adapters/http.ts`:

- Retry `429` and `503` up to 3 times
- Honor `Retry-After` when present, else 500ms × attempt
- Do not retry 401/403/404/409

#### 3.6 Error taxonomy

`src/domain/remote-error.ts`:

| Kind | HTTP / cause | User copy |
| --- | --- | --- |
| `auth` | 401 | “Sign in or paste a token for this host.” |
| `denied` | 403 | “GitLab/GitHub denied this account for that project.” |
| `not_found` | 404 | “Project or file not found, or you do not have access.” |
| `conflict` | 409 | “The branch changed. Reload and retry Save.” |
| `cors` | fetch throw / TypeError | Existing CORS proxy sentence |
| `rate_limit` | 429 after retries | “The host rate-limited this browser. Wait and retry.” |
| `connector` | hosted missing connection | “Connect GitLab for {host} and retry.” |
| `typst` | engine | “Preview/PDF is blocked in this host (CSP/WASM).” |
| `unknown` | other | status + detail |

Toasts and `loadError` use `kind` + message. Do not show raw `GitLab API 403: ...` to writers.

### Files

- `src/adapters/workspace-remote.ts` + tests
- `src/adapters/gitlab-api.ts` + tests
- `src/adapters/github-api.ts` + tests
- `src/adapters/http.ts` (new)
- `src/domain/remote-error.ts` (new)
- `src/stores/workspace.ts` (`saveRemote` / `saveGitlabFiles` / `saveGithubFiles`)
- `deploy/connectors/gitlab-repository/apiDefinition.swagger.json`

### Tests

- One `writeCommit` with two dirty files → one API call; SHAs updated; dirty cleared.
- `writeCommit` throws after no network success → dirty unchanged, no local SHA rewrite.
- Sequential fake remote in unit tests still works for single file.
- Skip missing dirty path → `count === 0`.
- Load >200 files throws; binary still skipped; 6-way concurrency (counter in fake remote).
- GitHub truncated → prefix listing mocked.
- 429 then 200 succeeds; 403 does not retry.
- Error mapper coverage for each kind.

### Acceptance

- Editing Markdown + Blockly then Save creates **one** commit containing both `docs/*.md` and `typst/rules.*`.
- Kill the second file in a mocked sequential world is irrelevant because production uses `writeCommit`.
- Toast: `Saved 2 files to GitLab.` matches written files.

---

## W4 — Publish UX and unsaved-work safety

**Problem.** `ConfirmDialog` is mounted and unused. Save publishes immediately. Workspace hops persist locally with no prompt. Dirty state lives only in the drawer subtitle. Disabled Save/Copy/Export have no reason. Boot failures open the connect dialog with an empty `catch`. Typst chip says “main thread”. Copy link is duplicated.

**User impact.** Reviewers hop repos thinking Git has the edit; Save looks broken on the sample; failed share links look like a blank studio.

### Design

#### 4.1 Three-way unsaved dialog

Extend `ConfirmDialog` (or add `UnsavedChangesDialog`) with:

- Title: “Unpublished local changes”
- Body: list dirty paths (cap 8 + “and N more”), plus “These edits exist only in this browser until Save.”
- Actions: **Cancel** | **Discard** | **Save** (Save hidden when `!canSaveRemote`, copy explains sample is local-only)

Return `'cancel' | 'discard' | 'save'`.

Call before: `openMenu`, `openMenu` from connect recents, `useSample`, `openWorkspaceLink` from the dialog when switching away from a dirty workspace. If Save is chosen, run `saveRemote` then proceed; on Save failure stay put.

`beforeunload`: keep `persistLocalWorkspace`; also `event.preventDefault()` when `isDirty` so the browser native prompt appears. Custom text is not reliable; local snapshot is the recovery path.

#### 4.2 Save review

When dirty and `canSaveRemote`, Save opens the same summary (paths + host/branch) then commits. Sample Save stays the existing error toast.

#### 4.3 Dirty chrome

- App bar: tonal chip or badge on Save, `Local changes · N`.
- Drawer `sourceLabel` stays.
- Tooltip on disabled Save: sample vs clean vs saving.
- Tooltip on Copy link: “Connect a GitHub or GitLab repo to copy a share URL.”
- Tooltip on Export PDF: “Wait until preview is ready.”

#### 4.4 Boot

Use `bootReady` in the template: skeleton/progress in `v-main` until boot finishes. On catch, set `loadError` / toast with mapped `remote-error`, **then** open connect. Never swallow.

Stale-remote-with-cache (`Showing your local copy…`): warning alert (already), **and** disable Save until a successful refresh or an explicit “Save local copy anyway” confirm (conflict risk). Prefer disable + “Retry connection”.

#### 4.5 Copy / status copy

- Remove app-bar **Copy link**; keep Workspaces menu + connect dialog.
- Chip: `Preview ready` / `Preview loading` / `Preview unavailable`. Keep compile mode in `title` tooltip only (`worker` vs `main thread`).
- Render `appConfig.brand.tagline` as caption under the app-bar title. First-run hosted: connect dialog already has role copy; add one line: “Writers edit Markdown. Publishers edit Typst rules. Developers send this link.”

### Files

- `src/composables/use-confirm-dialog.ts`
- `src/components/ConfirmDialog.vue`
- `src/components/AppShell.vue`
- `src/components/ConnectRepoDialog.vue`
- `src/config/app.config.ts` (`showSetupBanner` consumed or removed — consume as a one-time hosted/standalone hint, persist dismiss in `localStorage`)

### Tests

- Confirm composable queues and resolves three ways.
- Store/UI: dirty + open other workspace without confirm is impossible if the helper is used; test the helper + a thin store wrapper `openMenuEntryGuarded`.
- Boot catch surfaces message (component test with stubbed store).

### Acceptance

- Dirty sample → hop to another cached workspace prompts; Discard loads the other; Cancel stays.
- Dirty GitLab workspace → Save from the prompt publishes then hops.
- Closing the tab with dirty files still writes `localStorage` and shows the browser leave prompt.

---

## W5 — File tree, layout, loading, a11y polish

**Problem.** Flat path list mixes content, generated Typst, and `workspace.json`. `.workspace-split` is applied but undefined, so `h-100` cards do not fill the desktop pane. Milkdown/Blockly/preview have blank gaps. Skip target is a `div`. Preview `v-html` has no accessible name. Mode labels are ambiguous. `NotFoundView` is a dead end.

### Design

#### 5.1 Tree IA

Group by directory (`docs/`, `typst/`, Advanced). Default visible:

- Markdown files
- `typst/rules.blocks.json` labeled **Typst rules** (not the raw filename as the only title; keep path as subtitle)

Hidden by default (Advanced expansion):

- `typst/rules.typ` (generated, read-only if opened)
- `workspace.json` (read-only banner: “Changing this remaps folders; prefer a developer.”)

Do not open `rules.typ` as a second Blockly surface in the default list; one rules entry is enough. If Advanced opens `rules.typ`, show the existing generated textarea read-only.

#### 5.2 Desktop height

In `src/styles/main.css`:

```css
.workspace-split {
  min-height: calc(100dvh - 64px - 32px);
  align-items: stretch;
}
.workspace-split > .v-col,
.workspace-split .v-card {
  min-height: 0;
  height: 100%;
}
```

Ensure `#main-content` / `v-main` participate (`height: 100%` already on `#app`).

#### 5.3 Loading and empty

- `defineAsyncComponent` `loadingComponent`: compact `v-skeleton-loader` / progress.
- Blockly/Milkdown: local “Loading editor…” until `create()`/`inject()` resolve.
- Preview: if `status === 'ready' && !svg && !compiling && !compileError`, show “Preview will appear here.”
- Sanitize Typst SVG before `v-html` (DOMPurify SVG profile, or `iframe sandbox` if the dependency cost is worse than the CSP story). Add `role="img"` and `aria-label` from `composedTypst.title`. Announce compile errors via the existing alerts (already good).

#### 5.4 Landmarks and copy

- Put `id="main-content"` and `tabindex="-1"` on `<v-main>` or a `<main>` wrapping the slot.
- File path as `h2`; drawer workspace title as `h1` (visually subtitle-1 is fine).
- Switch labels: “Show Markdown source”, “Show generated Typst”.
- Not found: button already goes home; also offer **Open workspace…** by setting a query or a tiny event bus/`provide` to open the connect dialog.

### Files

- `src/components/workspace/WorkspaceFileTree.vue`
- `src/views/WorkspaceView.vue`
- `src/styles/main.css`
- `src/components/AppShell.vue`
- `src/components/workspace/TypstPreviewPane.vue`
- `src/components/workspace/MarkdownWysiwygEditor.vue`
- `src/components/workspace/TypstBlocklyEditor.vue`
- `src/views/NotFoundView.vue`
- `src/a11y/landmarks.axe.test.ts` (mount real shell fixture, not only hand-written HTML)

### Acceptance

- Desktop: editor and preview fill the pane below the app bar; Blockly/Milkdown hosts ≥ 420px and stretch.
- Default tree does not invite editing `rules.typ` or `workspace.json`.
- axe on mounted `AppShell` + sample tree: no serious WCAG2 A/AA issues for landmarks/skip.

---

## W6 — Connect dialog

**Problem.** Hosted still shows PAT fields (Phase 5 gap). GitHub is offered in hosted v1. Validation is toast-only. URL paste silently overwrites fields. Token fields are `password` with no reveal. Recents + form duplicate shell menu helpers.

### Design

1. **Hosted (`runtime.isHosted`):**
   - Provider list: GitLab only (or GitHub row disabled with “Standalone only”).
   - Hide PAT fields entirely.
   - Show connection status: “Using the GitLab connection for {origin}” / “No connection for {origin} — add one in Power Apps and retry.”
   - Open workspace calls connector remote, never `sessionStorage` tokens.

2. **Standalone:** keep PAT fields; add reveal/hide icon; `autocomplete="off"`.

3. Validation: disable **Open workspace** until `formLink` is non-null; `:error-messages` on owner/repo or project path; when `repoUrl` parses, set a caption “Filled from the pasted URL.”

4. Extract `workspaceIcon` + `openMenuEntry` into `src/composables/use-workspace-menu.ts` used by `AppShell` and the dialog.

### Files

- `src/components/ConnectRepoDialog.vue`
- `src/composables/use-workspace-menu.ts` (new)
- `src/stores/runtime.ts` (read-only)

### Tests

- Hosted: GitHub hidden, token inputs absent (Vue Test Utils + stub runtime).
- Invalid submit does not call `openWorkspaceLink`.
- URL paste fills GitLab origin + project.

### Acceptance

- Hosted publisher never sees a PAT box.
- Pasting `https://gitlab.example.com/pub/handbook/-/tree/docs-review/workspace` fills origin, path, branch, root.

---

## W7 — Hosted GitLab product path

**Problem.** Private self-hosted GitLab fails CORS in standalone. Hosted mode still uses `createGitlabApi` + PAT. `WorkspaceRecentService` is `null`, so hosted recents are empty and boot opens connect. Dataverse `upsert` `getAll()` scans the table. Hosted boot ignores local dirty cache. Connector swagger has no atomic commit.

This workstream **implements** remaining [`usable-code-app-plan.md`](./usable-code-app-plan.md) Phases 4–5 plus the gaps that plan did not yet treat as product bugs.

### Design

1. `src/adapters/remote-factory.ts`: `createWorkspaceRemote(source, runtime)` → fetch GitHub/GitLab in standalone; GitLab connector wrapper in hosted; GitHub hosted → explicit `connector` error (“GitHub is not available in the hosted studio”).

2. `src/adapters/gitlab-connector.ts`: map generated `ListTree` / `GetFile` / `PutFile` / `PostFile` / `CreateCommit` onto `WorkspaceRemote`. Page by length 100. Pick connection by normalized origin. Missing connection → `kind: 'connector'`.

3. Store `openRemote` / `saveRemote` **always** go through the factory. Stop constructing `createGitlabApi` in the store.

4. Dataverse:
   - Keep the placeholder client until PAC generates it; factory already no-ops.
   - When generated: `upsert` filters by `sourcekey` (or caches id). Do not `getAll` to find a row if the client can query.
   - `chooseWorkspaceBoot`: hosted + empty recents + dirty `cachedWorkspaces[0]` → `{ kind: 'cached' }` so a publisher with a full disk and a down Dataverse still sees their draft. Empty everything → connect (not sample).

5. Recents sync: `queueHostedRecentSync` should retry once on failure; show menu subtitle when `recentsError` is set.

6. Tenant still required for CSP spike (`deploy/PHASE0.md`, `deploy/CSP.md`). In-repo: keep main-thread Typst fallback; map engine failure to `typst` errors.

7. Document standalone private GitLab: CORS or `VITE_GITLAB_API_BASE_URL` proxy remains required; do not pretend Pages fixes it.

### Files

- `src/adapters/remote-factory.ts` (new)
- `src/adapters/gitlab-connector.ts` (new)
- `src/stores/workspace.ts`
- `src/domain/workspace-recent.ts` (`chooseWorkspaceBoot`)
- `src/adapters/dataverse-recents.ts`
- `src/components/AppShell.vue` (bootstrap via `initHostedRecents()`, not inline generated import)
- `src/bootstrap/hosted-recents.ts` (new)
- Connector swagger + `deploy/connectors/README.md`
- `README.md` hosted vs Pages table (short pointer)

### Tests

- Factory: standalone GitLab uses fetch remote; hosted GitHub throws mapped error; hosted GitLab uses fake generated service.
- Connector wrapper: tree paging by 100; CreateCommit maps actions.
- `chooseWorkspaceBoot` hosted with empty recents + dirty cache → cached.
- Dataverse upsert uses filter/id cache (fake client).

### Acceptance (in-repo)

- `pnpm dev` unchanged: sample loads, public GitHub still fetch+PAT.
- Hosted flag + null generated client: connect dialog, no PAT, no crash.

### Acceptance (tenant, not blocking in-repo PRs)

- User A Save appears as User A in GitLab as **one commit**.
- User B without ACL gets denied copy, no tree.
- Two origins, two connections, no token mix.

---

## W8 — Maintainability, coverage, leftovers

**Problem.** `useWorkspaceStore` mixes persistence, credentials, remote I/O, recents, and editing. Coverage include list stops at domain/adapters. HTML tokens drop with no diagnostic. GitLab URL heuristic is broad. Import extensions mixed. `ts/no-unsafe-*` off globally. Hosted recent sync is fire-and-forget (partially W7).

### Design

#### 8.1 Store split (after W3/W7 so the remote seam is stable)

Keep **one Pinia store** as the Vue façade (components keep `useWorkspaceStore()`). Move implementations to:

| Module | Owns |
| --- | --- |
| `src/stores/workspace-credentials.ts` | GitHub token, GitLab origin map, sessionStorage |
| `src/stores/workspace-persistence.ts` | snapshot, debounce, quota warning |
| `src/stores/workspace-remote-session.ts` | `openGeneration`, load/save via factory |
| `src/stores/workspace.ts` | files, dirty, activePath, composedTypst, wiring |

No behavior change; move tests with the functions.

#### 8.2 Coverage and tests

Expand `vite.config.ts` `coverage.include` to:

- `src/stores/workspace.ts` (and extracted modules)
- `src/stores/runtime.ts`
- `src/adapters/remote-factory.ts`, `gitlab-connector.ts`
- `src/engines/typst/typst-client.ts` (already tested)

Add:

- `saveRemote` integration tests (mocked remotes) for atomic success and mapped errors
- Vue Test Utils: `TypstPreviewPane` debounce + stale generation drop
- Vue Test Utils: `ConnectRepoDialog` hosted vs standalone
- `AppShell` boot: link vs sample vs connect
- axe: mount `AppShell` with a stubbed workspace, not a string fixture only

Keep thresholds at 80/80/70/80 on the expanded include set; do not lower them.

#### 8.3 Markdown → Typst diagnostics

On `html` tokens, push a diagnostic: “Raw HTML was omitted from the Typst body.” Surface via `composedTypst.diagnostics` (already rendered in the preview pane). Document boring-Markdown in `workspace/docs/getting-started.md` if not already clear.

#### 8.4 URL heuristic

`isGitlabUrl`: true for `gitlab.com`, host containing `.gitlab.`, or path including `/-/`. Remove `parts.includes('-')` as a sole signal (too broad). Add tests: `https://github.com/acme/handbook` stays GitHub; `https://git.example.com/acme/handbook` without `/-/` is **not** silently GitLab (treat as unknown / GitHub-like only if documented). Prefer: if host is not GitHub and path has `/-/tree|blob`, GitLab; else if host includes `gitlab`, GitLab; else GitHub owner/repo.

#### 8.5 Lint / imports

- Enable `ts/switch-exhaustiveness-check` for `src/domain/**`.
- Leave `no-unsafe-*` off for Vue islands; turn **on** for `src/domain/**` and `src/adapters/**`.
- Standardize TypeScript imports to include `.ts` as the store already does.

#### 8.6 Dead config

If W4 consumes `showSetupBanner`, delete nothing. If product later rejects a banner, remove the flag in the same PR that deletes the unused export.

### Acceptance

- `pnpm check` green with expanded coverage.
- No `createGitlabApi` import from `stores/workspace.ts`.
- HTML in a sample paragraph shows a warning in Preview, not a silent drop.

---

## Finding → workstream map

| Finding | Stream |
| --- | --- |
| WYSIWYG corrupts YAML `---` / preview `Untitled` | W1 |
| Crepe ignores external `modelValue` / same-path hop stale body | W1 |
| Silent default Typst program on parse error | W2 |
| Blockly swallows validation errors | W2 |
| Generated `rules.typ` in the default tree | W2 + W5 |
| One Git commit per dirty file / partial publish | W3 |
| Save count includes skipped paths | W3 |
| Unbounded sequential blob load | W3 |
| No 429 retry | W3 |
| GitHub truncated tree hard-fail | W3 |
| Generic GitLab/GitHub error strings | W3 + W4 |
| Confirm dialog unused; dirty hop; no Save review | W4 |
| Weak global dirty indicator; disabled actions unexplained | W4 |
| Boot `catch` empty; `bootReady` unused | W4 |
| Duplicate Copy link; “main thread” chip; unused tagline/banner | W4 |
| `localStorage` quota warning only | W4 (keep warning; block hop if persist failed) |
| Cross-machine drafts missing | Out of v1; W4 copy states “this browser only” |
| Flat file tree; editable `workspace.json` | W5 |
| Missing `.workspace-split` CSS | W5 |
| Blank async editors / blank preview | W5 |
| Preview `v-html` XSS/a11y | W5 |
| Skip link / heading / toggle labels / 404 | W5 |
| Connect validation, token reveal, URL vs fields | W6 |
| Hosted PAT fields; hosted GitHub | W6 + W7 |
| CORS private GitLab; missing `gitlab-connector` / factory | W7 |
| Dataverse stub + `getAll` upsert; hosted boot vs cache | W7 |
| Store god object; generated import in AppShell | W7 + W8 |
| Coverage excludes UI/save | W8 |
| HTML dropped in markdown→Typst | W8 |
| GitLab URL `parts.includes('-')` | W8 |
| Import extension mix; eslint unsafe rules | W8 |
| Mobile overflow / drawer / stacked preview | Deferred (v1 non-goal) |
| No MR/PR, no Word export, no offline | Deferred |

---

## PR slicing

Implement as stacked PRs against `main`, each green with `pnpm check` (and `pnpm build` + `pnpm check:bundle` when adapters or Vue islands change).

| PR | Title | Streams |
| --- | --- | --- |
| 1 | Preserve Markdown frontmatter in the visual editor | W1 |
| 2 | Fail visibly on invalid Typst rule programs | W2 |
| 3 | Atomic multi-file Save and remote load limits | W3 |
| 4 | Unsaved-changes prompts, Save review, boot errors | W4 |
| 5 | File tree IA, split layout, loading and a11y | W5 |
| 6 | Connect dialog hosted vs standalone | W6 |
| 7 | Hosted GitLab remote factory and Dataverse recents | W7 |
| 8 | Split workspace store and expand coverage | W8 |

PR 7 can start in parallel with 4–6 once PR 3 lands (`WorkspaceRemote.writeCommit` + error types). PR 1 must land first.

---

## Testing strategy (all streams)

**Always, before claiming a stream done:**

1. `corepack pnpm check`
2. `corepack pnpm build` and `corepack pnpm check:bundle` if chunks or workers change
3. Manual desktop (`pnpm dev`, ≥960px):
   - W1: heading edit on `docs/release-notes.md`, source fences, preview title
   - W2: break `rules.blocks.json` locally, reload, confirm block
   - W3: dirty two files, Save, one commit on a test repo
   - W4: dirty hop prompt
   - W5: tree Advanced, split height
   - W6: paste GitLab URL
   - W7: hosted flag / `VITE_POWER_APPS_HOST=1` without PAC still standalone-safe

Do not treat the existing axe string fixture as coverage for production landmarks after W5.

---

## Open tenant dependencies (cannot finish in this repo alone)

Copied from the Code App plan; still true:

- Code Apps enabled; Premium licenses
- CSP for workers/WASM recorded in `deploy/CSP.md`
- Custom connector imported; per-user, per-origin connections
- `pa app add data-source` generating `WorkspaceRecentService.ts`
- Two-user ACL test on a private project

In-repo streams W1–W6 and most of W8 do **not** wait on the tenant. W7 is coded against fakes until PAC overwrites `src/generated/`.
