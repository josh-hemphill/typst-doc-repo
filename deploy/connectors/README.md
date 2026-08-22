# GitLab Repository custom connector

One connector definition; **one Power Platform connection per GitLab instance**. A PAT issued by gitlab.com cannot call a self-hosted host.

Create or update:

```bash
pac connector create \
  --api-definition-file deploy/connectors/gitlab-repository/apiDefinition.swagger.json \
  --api-properties-file deploy/connectors/gitlab-repository/apiProperties.json
```

Connection parameters:

| Parameter          | Example              | Meaning                           |
| ------------------ | -------------------- | --------------------------------- |
| `gitlabOriginHost` | `gitlab.example.com` | Hostname only                     |
| `api_key`          | `glpat-…`            | `PRIVATE-TOKEN` for **that** host |

Publishers who hop between work, gitlab.com, and a partner GitLab create additional connections from this same connector. The studio matches `workspace.origin` to the connection host (hosted path) or to a per-origin token map (standalone).

Operations: `ListTree`, `GetFile`, `PutFile`, `PostFile`, `CreateCommit`. Do not rely on `x-next-page`; page with `per_page=100`. Hosted Save uses `CreateCommit` so Markdown and Typst rules land in one Git commit.

Spike steps: [`../PHASE0.md`](../PHASE0.md).
