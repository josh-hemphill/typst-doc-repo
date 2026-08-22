---
title: Release notes
author: Docs team
date: 2026-08-21
---

# Release notes

## Preview engine

The browser loads Typst WebAssembly **in a worker after first paint**. Editing never waits on WASM; the preview pane fills in when the compiler reports ready.

## Visual rules

Blockly is an isolated editor island. It is not mounted at the same time as the Markdown WYSIWYG editor. The committed `rules.typ` file is generated from the block program so publish tooling stays deterministic.

## Export

When the worker is ready, Export PDF asks Typst for a PDF `ArrayBuffer` and downloads it. Word export remains a native-side concern (`typort`).
