> Historical phase notes. See FINAL_HARDENING_REPORT.md for subsequent fixes and current validation limits.

# Phase 1 continuation — 3 November 2026

Status: local changes verified; live Google authorization remains blocked by external Firebase configuration. Do not mark Phase 1 complete yet.

## Changes continued from the prior agents

- Preserved their settings, navigation, shared confirmation, and Workspace work.
- Fixed the Workspace TypeScript error and token expiry handling. Repeated requests with the same token no longer extend its lifetime. Browser reloads can use the valid server token; a server restart requires reauthorization while retaining folder IDs.
- Reconnection validates persisted folder type and parent before reuse. Authorization, permission, and network failures stop initialization instead of silently creating replacements. Missing folders are shown accurately and can be repaired from settings.
- Status checks verify the backup and attachment folders with Google when authorized. Offline IDs are labelled as saved, rather than connected. Disk write failures no longer report successful configuration saving.
- Failed disconnects report errors. Connection errors remain visible with their specific cause. Loading controls prevent repeated submissions.
- Reused the shared confirmation dialog for existing delete modals, draft audit deletion, and sales below cost. Added focus containment, Escape handling, focus restoration, scroll locking, and dialog labels.
- Fixed mobile toast/alert widths and footer wrapping. The closed mobile sidebar is inert; the open sidebar contains focus and supports Escape.
- Fixed settings navigation when only the query string changes. Settings tabs support keyboard arrows, Home, and End and retain their selected URL parameter.
- Applied viewer guards to the sales and returns aliases and hid unavailable write controls in navigation and audit history.
- Normalized remaining business labels and number formatting. Corrected the dashboard's invented 57% comparison and misleading positive label for falling sales.
- Added login labels/autocomplete and hid demo login shortcuts in production builds.

## Verification

- `npm run lint`: passed.
- `npm run build`: passed; existing large bundle warning remains.
- Full test command from `npm test`, executed with a disposable working directory to protect application data: 146 tests passed, zero failures.
- Nine new Workspace tests cover configuration persistence, folder reuse, permission failures, failed disk writes, revoked/expired tokens, missing attachments, upload destination, and backup destination. Google responses in these tests are mocked; these are not proof of a live cloud connection.
- `scripts/phase1-qa.mjs` captures 17 route/tab variants at 1440, 768, and 375 pixels and checks overflow, runtime errors, confirmation focus, mobile navigation, alerts, and viewer restrictions. Artifacts are written to `%TEMP%/v-inventory-phase1-qa`.

## External blocker and remaining acceptance checks

Clicking the real Google reconnection button reached Firebase and returned `CONFIGURATION_NOT_FOUND` for the configured `v-inventory-72e21` project, before an account chooser could open. The project configuration is read from `firebase-applet-config.json`. The user authorized opening sign-in, and the attempt was made in the visible review browser.

The Firebase project owner must check Authentication setup and enable the Google sign-in provider, then verify the deployed domain is authorized. If the Firebase configuration points to the wrong project, supply the correct project's configuration instead. No credentials or permissions were changed during this continuation.

After that is resolved, complete these live checks:

1. Sign in through settings and verify the connected account and folder status.
2. Confirm the existing backup and attachment folder IDs are reused.
3. Create a real backup and verify its spreadsheet and JSON files in the backup folder.
4. Upload a document through the existing Drive upload service with `folderName: 'Attachments'` and verify its destination.
5. Reload, sync, disconnect, reconnect, and verify folder IDs remain unchanged and no duplicate system folders appear.

The code was left uncommitted. Existing modified runtime data files were preserved; automated regression tests used disposable data directories.
