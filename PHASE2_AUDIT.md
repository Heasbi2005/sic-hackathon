> Historical phase notes. See FINAL_HARDENING_REPORT.md for subsequent fixes and current validation limits.

# Phase 2 reliability audit — current findings

Implemented and verified:
- Fixed invoice modal hooks being called conditionally, which broke reopening/closing flows.
- Reproduced blank PDF downloads (both short and 100-row outputs were blank one-page PDFs).
- Fixed export clone layout by keeping the exported node in normal flow inside a positioned host.
- Reset inherited letter spacing to preserve Arabic shaping. Downloaded and rendered short and four-page 100-row samples; inspected first and final pages.
- Removed automatic print dialogs on PDF failure; the action now surfaces an Arabic error and preserves the separate print workflow.
- Preserved zero-valued line totals in fully discounted invoices.
- Sales now validate aggregate quantities across repeated product lines, and reject fractional/non-finite pieces before changing inventory.
- Serialized manual/background cloud writes. Replaced destructive clear-then-write synchronization with one atomic Sheets batch, with literal typed values and capacity growth.
- Exposed background synchronization errors in Workspace status/settings.
- Backup JSON failure no longer returns a successful complete-backup result.

Validation: 149 tests passed using a disposable data directory; build and lint passed. Browser PDF probe: scripts/phase2-pdf-probe.mjs. Samples and rendered previews: %TEMP%/v-inventory-phase2-pdf.

Production sign-off is NOT complete. Remaining audit work includes:
- Fire-and-forget local persistence in server/storage.ts still catches disk write errors without failing the originating mutation. Verify and repair durable acknowledgement/rollback before client delivery.
- Audit FEFO eligibility: current allocation excludes quarantine but still permits batches marked expired, and explicit selected batches can spill into others.
- Complete live create/update/delete/reconnect/attachment failure tests for the changed atomic Sheets implementation. Prior live Drive connection, sync and backup succeeded before this phase; that is not proof of the new implementation.
- Run real invoice-modal open/close/download workflows for purchase, sale, returns and thermal variants, beyond the standalone report exporter probes.
- Finish targeted manual end-to-end purchase/sale/return/damage/audit checks and the broader swallowed-error review.

Existing uncommitted Phase 1 changes and live data were preserved. No deployment or commit was made.
