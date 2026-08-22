# Dataverse schema

Publisher prefix `tds`. One user-owned table for “repos I have worked with”.

## Workspace Recent (`tds_workspacerecent`)

Ownership: UserOwned. Primary name: `tds_name`. Entity set: `tds_workspacerecents`.

| Logical name       | Display name   | Type     | Required | Max length |
| ------------------ | -------------- | -------- | -------- | ---------- |
| `tds_name`         | Name           | String   | yes      | 200        |
| `tds_sourcekey`    | Source Key     | String   | yes      | 500        |
| `tds_provider`     | Provider       | Choice   | yes      | —          |
| `tds_origin`       | Origin         | String   | no       | 200        |
| `tds_projectpath`  | Project Path   | String   | yes      | 400        |
| `tds_branch`       | Branch         | String   | yes      | 200        |
| `tds_rootpath`     | Root Path      | String   | no       | 400        |
| `tds_lastfilepath` | Last File Path | String   | no       | 500        |
| `tds_lastopenedon` | Last Opened On | DateTime | yes      | —          |

### Provider choice (`tds_provider`)

Values are `optionValuePrefix * 10_000 + local`. Prefix `72710`.

| Value     | Label  |
| --------- | ------ |
| 727100000 | GitHub |
| 727100001 | GitLab |

## Out of this schema

No SharePoint lists, approval queues, SLA columns, or extra personas. File content stays in GitLab. Dirty drafts stay in the browser `localStorage` cache.
