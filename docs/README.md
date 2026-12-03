# Documentation index

| Doc | Read when |
| --- | --- |
| [architecture.md](architecture.md) | anything non-trivial: process model, key files, routes, IPC channel table, data flows, checklists, tech debt |
| [design.md](design.md) | any UI change: design rules, tokens, global control/page classes, page skeleton, shell layout |
| [feature-development.md](feature-development.md) | adding a page, dialog or backend call: recipe, layout, UI elements, auth/permissions, `@swimresults/angular` methods, planned features vs. backend routes |
| [ipc-communication.md](ipc-communication.md) | touching multi-window sync / `alge:*` and `display:*` channels |
| [display.md](display.md) | live display (projector, TV, LED wall): concepts, data flow, scenes, rendering, config format, presets, IPC, how to add columns/scenes/fields |
| [plans/display.md](plans/display.md) | the display's implementation plan (implemented): decisions and deviations per step |
| [plans/releases.md](plans/releases.md) | releases plan (planned): versions, tags, dev/master publishing, bilingual release notes on GitHub and in the app |
| [protocols/omega-osm6.md](protocols/omega-osm6.md) | OMEGA serial parsing (`omega.service.ts`), serial framing in `main.js` |
| [protocols/samples/osm6-example-heat.txt](protocols/samples/osm6-example-heat.txt) | a real labelled OSM6 capture of one heat, for testing the parser |

Project overview and tech stack: [../README.md](../README.md). Agent quick start: [../AGENTS.md](../AGENTS.md).
