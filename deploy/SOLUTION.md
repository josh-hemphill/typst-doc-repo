# Unmanaged solution — Typst Doc Studio

Publisher `typstdocstudio` (prefix `tds`). Solution `TypstDocStudio` version `1.0.0.0`. **Unmanaged** so a maker can still add a GitLab host.

This document is the packing recipe. A complete `.zip` only exists after the Code App, connector, table, and role exist in a Dataverse environment. `pnpm provision` writes metadata under `deploy/generated/` (gitignored). It does **not** invent table XML or embed tokens.

## Components

| Kind                 | Name                      | Notes                                                                                                       |
| -------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------- |
| code-app             | Typst Doc Studio          | Push with `pnpm power:push`. Do not set POWER_APPS=1 on GitLab Pages.                                       |
| custom-connector     | GitLab Repository         | Import from deploy/connectors/gitlab-repository/. Host is a connection parameter.                           |
| table                | tds_workspacerecent       | User-owned recents only. File content stays in GitLab.                                                      |
| security-role        | Typst Doc Studio User     | User-level CRUD on recents. Not a GitLab role.                                                              |
| connection-reference | tds_gl_gitlab_com         | Template for gitlab.com. Users create their own PRIVATE-TOKEN connection. Do not embed a maker PAT.         |
| connection-reference | tds_gl_gitlab_example_com | Template for gitlab.example.com. Users create their own PRIVATE-TOKEN connection. Do not embed a maker PAT. |

## Connection references

One reference **template** per GitLab origin. Each user creates their own Power Platform connection (`gitlabOriginHost` + `PRIVATE-TOKEN`) for that host. Do **not** mark the connection as embedded / shared with app users in a way that reuses a maker token.

| Logical name                | Display name | GitLab host        | Embed token |
| --------------------------- | ------------ | ------------------ | ----------- |
| `tds_gl_gitlab_com`         | GitLab.com   | gitlab.com         | no          |
| `tds_gl_gitlab_example_com` | GitLab work  | gitlab.example.com | no          |

## Out of this solution

- Power Automate flows, approvals, and SLA
- SharePoint libraries
- GitHub hosted remotes (standalone fetch only)
- Bundled sample workspace
- Shared maker GitLab PAT

## After the environment exists

Create the solution in the maker portal (or `pac solution init`), add the components above, then:

```bash
pac solution export --name TypstDocStudio --path deploy/generated/TypstDocStudio.zip --managed false
pac solution unpack --zipfile deploy/generated/TypstDocStudio.zip --folder deploy/generated/solution --packagetype Unmanaged
```

Commit unpacked YAML from that export when you want source control of the live solution. Until then, treat `deploy/generated/solution/` as a metadata skeleton plus a copy of the custom connector OpenAPI.

## Import on another environment

1. Import the unmanaged zip.
2. Users create GitLab connections (one PAT per origin they use).
3. Share the Code App. Assign **Typst Doc Studio User**.
4. Do not paste GitLab origins into Code App CSP `connect-src`; hosted Git I/O uses the connector proxy.
