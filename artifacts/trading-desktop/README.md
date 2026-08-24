# NexusAI Trading Robot desktop build

Build the unsigned portable Windows executable from the workspace root:

```powershell
corepack pnpm desktop:build
```

The executable is written to `artifacts/trading-desktop/dist`.

The desktop client deliberately fails closed when no backend is configured. Before launching, use one of these configurations:

- Set `DATABASE_URL` to start the API bundled in the executable. The desktop process creates and injects an ephemeral loopback API key.
- Set `NEXUS_API_URL` to use an explicitly selected `http` or `https` API. Set `NEXUS_API_KEY` as well when that API requires authentication.

Without either variable, the interface can be inspected but readiness remains `Not ready`, signal pipelines cannot run, and no orders can be placed.
