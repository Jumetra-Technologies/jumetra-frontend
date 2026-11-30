@AGENTS.md

## UI standards

- Scrollbars: every scroll area gets HHIP's elastic 6px scrollbar automatically from `<ElasticScrollbars />` in `app/layout.tsx` (engine: `lib/ui/elastic-scrollbars.ts`). Make things scroll with normal `overflow-*-auto` classes; never add custom scrollbar CSS or wrappers. Opt a subtree out with `data-native-scrollbar`.

## Desktop releases

- The desktop app, its checks and its releases live in [Jumetra-Technologies/kiungo](https://github.com/Jumetra-Technologies/kiungo). `__tests__/DesktopLivesInKiungo.test.ts` fails if desktop code comes back here.
- `packages/core|ui|lab` stay here because the website uses them; kiungo has its own copy, so a change both need is made in both repositories for now.
