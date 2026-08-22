---
title: Getting Started
author: Docs team
date: 2026-08-21
---

# Getting started

This repository keeps **human-editable Markdown** separate from the **Typst rules** that turn it into a predictable published document.

## Who edits what

- Writers and publishing staff edit Markdown in the visual editor. Frontmatter (`title`, `author`, `date`) becomes Typst metadata.
- Formatting lives in the Blockly rules program. Saving that program regenerates `typst/rules.typ` so CI and `typort` can compile without the browser.

## Document structure

1. Cover metadata from this file's frontmatter
2. A generated table of contents
3. The Markdown body, converted with a fixed CommonMark → Typst mapping

> Keep Markdown boring: headings, lists, tables, links, and fenced code. Visual rules own page size, numbering, and headers.

## Sample table

| Role | Edits | Source of truth |
| --- | --- | --- |
| Writer | Markdown body | `docs/*.md` |
| Publisher | Visual Typst rules | `typst/rules.blocks.json` |
| Developer | Mapping + app | `src/domain` |

See [Release notes](./release-notes.md) for the current preview pipeline.
