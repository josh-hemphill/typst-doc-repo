Generated Power Apps clients live here.

`WorkspaceRecentService.ts` is a hand-checked placeholder (`null`) until a maker runs:

```bash
pnpm exec pa app add data-source --connector dataverse --table tds_workspacerecent
```

Do not hand-edit the PAC output after that command.

`GitlabRepositoryService.ts` is the same kind of placeholder until:

```bash
pnpm exec pa app add data-source --connector <gitlab-connector>
```

After PAC writes that client, set `VITE_GITLAB_CONNECTOR_HOST` to the hostname that connection is authorized for, or append `{ originHost, client }` in `src/config/gitlab-connector-bindings.ts`. One generated client = one connection = one GitLab origin.
