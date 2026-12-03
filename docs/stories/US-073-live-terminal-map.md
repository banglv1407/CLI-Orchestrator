# US-073 Live terminal map, octopus identity, pinned Settings and confirmed exit

## Status

implemented

## Lane

normal with stronger native validation: existing behavior, UI contract and native
window behavior. User explicitly requested confirming a complete exit instead
of hiding to the system tray.

## Product Contract

- Show connected live mini-terminal cards as a navigable map with clear terminal
  type badges, horizontal/vertical arrangement, zoom, drag and reset/fit controls.
- Use the map as the single mini-terminal surface. The main terminal and
  mini-web placements keep their own controls. Each card exposes a working live
  preview, title, switch-session action and stop/close action.
- The user can type and paste into a preview. The main PTY remains authoritative;
  map mirrors must never resize it, duplicate sessions, or send protocol replies.
- The user can select and copy text at any map zoom, use the preview context
  menu to copy or paste, and browse parsed scrollback with a return-to-live
  control. Completed sessions can still be read until dismissed.
- Existing explicit group selection may broadcast; graph links alone never do.
- Preserve link/reparent/unlink behavior, session output and local layout state.
- Use a stylized octopus/terminal icon consistently for the app, native executable,
  activity bar, map and favicon.
- Settings always appears at the bottom, cannot be hidden, and remains accessible
  when navigation overflows or the map is expanded.
- Closing CLX presents localized Exit/Cancel confirmation. Cancel/dismiss keeps
  the app and terminals running. Exit stops owned sessions and closes the app.
  Do not register a system-tray icon or hide the window on close.

## Relevant Product Docs

- `docs/product/terminal.md`
- `assets/brand/README.md`

## Design Notes

`TerminalPreviewStore` coalesces updates from the parsed main xterm screen at
40ms intervals, only for subscribed cards. Map xterms are independent readable
cursor-window mirrors; their dimensions never affect `resize_cli`. User input
goes through the existing recipient/paste handling and protocol replies are
discarded. Stable preview mounts survive dragging, zoom and arrangement changes.
Preview scrolling reads parsed rows from the same buffer. While a selection or
history window is open, incoming output stays in the main buffer until the card
resumes live updates. The existing terminal mouse zoom addon aligns selection
coordinates with the displayed card.

Type badges infer explicit agent metadata and SSH identity before shell titles;
an unrecognized registered CLI retains its user-defined name. Filters/arrangement
are presentation only. The native app owns the quit confirmation and disposes
the running PTYs only after positive confirmation.

## Validation

| Layer | Expected proof |
| --- | --- |
| Unit | Parsed-screen frame, cursor window, coalescing/unsubscribe, type inference, layout/cycles, pinned Settings, native localized exit copy |
| Integration | Build, locale audit, default Rust compile |
| Browser | Map-only previews, live updates to inactive cards, exact input/paste recipients, copy at non-default zoom, scrollback/resume, no implicit broadcast, no PTY resize from map actions, drag persistence, grouping, navigation overflow and locales |
| Native | Packaged EXE, real PTY typing in map, confirmed/canceled/dismissed native exit, process cleanup and octopus icon |

## Evidence

- 25 Node checks passed for live frames, coalescing, types, graph links, drag
  persistence, mandatory Settings, shortcuts and group input.
- 3 standalone Rust native-language checks passed. Default-feature offline
  `cargo check` and the standard production build passed (existing warnings).
- Locale audit passed: 1,747 complete en/vi/ko messages.
- Production React/xterm with simulated IPC: 18 map/context/navigation cases and
  25 shortcut/editor regressions passed with zero exceptions. Map checks cover
  live inactive output, direct typing/Shift+Enter, Unicode bracketed paste, exact
  recipients, no implicit graph broadcast, no PTY resizing from map actions,
  dragged-position reload, directions/types, light-theme readability, and pinned
  Settings on a 1024x500 window. Reports `.temp/terminal-links/report.json` and
  `.temp/terminal-shortcuts/report.json`.
- Generated octopus icon master and prompt are in `assets/brand/`; built-in
  imagegen was used. Tauri generated the native icon sets. The shared 256x256 UI
  PNG has actual transparent corners; see `.temp/live-map-release/icon-report.json`.
- Portable `src-tauri/target/release/CLX (1125 Live Map).exe`, v0.2.3,
  43,698,176 bytes, Windows x64 PE32+ GUI, SHA256
  `7B742F4AA6D0E97B16E22B46EAC2925E28C1856A22E6C894D56E876539AAD5D1`.
  All 285 recorded source/icon inputs stayed unchanged; DLL imports inspected.
  Report `.temp/live-map-release/artifact.json`. The previous portable executable
  is preserved.
- Packaged Windows validation passed 5 existing shortcut/startup/PTY checks and
  7 feature checks: actual map typing/output, exact child source/directory,
  orientation/full map/pinned Settings, duplicate-close guard, en/vi cancel,
  Korean dialog dismissal, and positive exit with both owned shell PIDs gone.
  Exit returned code 0 and both owned shell PIDs were gone. The existing desktop
  CLX process was preserved. Final summary/capture:
  `.temp/live-map-release/native-report.json` and `native-map.png`.
  Full final run: `.temp/terminal-map-native/fc460ad7-40c5-4589-ac96-9ac16d67365c/`.
- Native dialog captions/buttons were read through Win32 and captures after
  UI Automation returned no descendants. Some DirectUI buttons report control
  ID zero, so the harness uses the custom OK/Cancel IDs from the locked rfd
  Windows backend. The actual native dialog drives the application callback;
  no exit IPC is mocked. This resolved harness friction is recorded in
  `scripts/native-exit-dialog.ps1`.
- Native input uses DevTools/Win32 automation. Physical OS keyboard interception,
  external agent providers and non-Windows runtimes were not exercised.

### Portable delivery 2026-11-27

- Rebuilt the current source through `build-portable.bat` with the production
  name `CLX (1127)`. Artifact: `src-tauri/target/release/CLX (1127).exe`, v0.2.3,
  Windows x64 PE32+ GUI, 43,698,176 bytes, SHA256
  `794AF155541BB3776A47D18ECB37424D61DAC69FFB739FC35B15932BAEE07E94`.
- All 285 source/icon inputs were unchanged during the build and match the
  previously validated live-map release. DLL imports and executable metadata
  were inspected; `.temp/release-1127/artifact.json` records the artifact.
- Reran 25 Node checks and the 1,747-message en/vi/ko audit successfully. The
  existing browser evidence above remains applicable to the unchanged source.
- Fresh packaged Windows validation passed all 12 individual checks (five
  baseline checks plus seven live-map/native-exit checks). Confirmed exit code
  0 with no remaining owned shell processes; existing CLX process 2932 was
  preserved. Reports/capture: `.temp/release-1127/native-report.json` and
  `.temp/release-1127/native-map.png`. Full native run:
  `.temp/terminal-map-native/1ff5281f-1ce3-443f-ad47-86e45eb59411/`.

### Map-only terminal previews

- Retired the side and bottom mini-terminal panes, their display and scale
  preferences, and their independent xterm mirrors. US-063 is historical.
- 58 Node checks and the 1,747-message en/vi/ko audit passed. Browser runs
  passed 20 map cases, 23 shortcut cases, 11 group-input cases, 12 search
  cases, and the locale smoke. The map cases exercise exact selection at 85%
  zoom, context copy/paste, scrollback and return to live output, and completed
  cards. Browser IPC uses fixtures.
- Built [CLX (1127 Map).exe](../../src-tauri/target/release/CLX%20%281127%20Map%29.exe)
  v0.2.3 with the standard portable build. Windows x64 GUI, 43,694,080 bytes,
  SHA256 9009BC223F2F0F19A1F75479F5D31C9ECA62E99A63DEE4A9588DAF67C38267B5.
- The packaged app passed 5 startup, shortcut and real PTY checks plus
  7 native map and close tests. Typing in each map card ran in its own PTY.
  Native Exit returned code 0 and both owned shells exited. The pre-existing
  CLX process was preserved. Reports are in
  .temp/terminal-map-native/22412416-2b7c-4107-940d-417016e60a9c/.
- The group-input and search browser fixtures use isolated production builds
  with test observers. The native exit fixture reads owned process IDs with a
  Win32 snapshot because the restricted Windows runner denied the WMI query.
