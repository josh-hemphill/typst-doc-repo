# Code Apps CSP for Typst Doc Studio

Code Apps enforce a strict Content Security Policy. This studio creates a **module worker** and loads **Typst WASM**. Defaults historically include `worker-src 'none'`.

Fill in the exact strings from the Phase 0 spike. Until then, start from:

```text
worker-src 'self' blob:
script-src 'self' 'wasm-unsafe-eval'
connect-src 'self' https://*.azure-apim.net https://*.dynamics.com https://*.powerapps.com
font-src 'self' data:
style-src 'self' 'unsafe-inline'
frame-src 'self' blob:
```

Notes:

- Prefer fixing `worker-src` so Typst stays off the UI thread. The engine already falls back to **main-thread** compile when `new Worker` throws or workers are missing (shell chip: `Typst ready (main thread)`).
- Hosted Git I/O goes through the connector proxy. Do **not** add GitLab origins to `connect-src` for the Code App path.
- Each GitLab instance is a separate connection; CSP does not replace forge ACLs.
- If dynamic `import()` of engine chunks is blocked, rebuild with `POWER_APPS_COLLAPSE_ENGINES=1` (`pnpm power:push:csp`). Typst, Blockly, and Milkdown then share one JS chunk. WASM stays a separate asset and must not be inlined into the eager shell.

Admin path (names vary): Power Platform admin center → Environment → Settings → Security → Content Security Policy (Code Apps / `PowerApps_CSPConfigCodeApps`).
