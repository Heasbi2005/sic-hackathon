# Recipe Photo → Reviewed Recipe → Saved Recipe

**Status:** staged implementation in progress. Phase 0 architecture and the initial manual recipe library are implemented. The current code now includes a private Storage bucket migration, bounded image upload + provider-backed structured extraction endpoint, draft review/save, and persisted private image paths. Assistant search, scheduled draft/image cleanup, image preview after reload, and verified Supabase migration deployment remain follow-up work. Run migration `0006_recipe_images.sql` before enabling uploads.

## Product contract

A tenant member can upload a photo (or a small set of photos) of a printed or handwritten recipe, review what the system extracted, correct it, and explicitly save it to that tenant's recipe library. A saved recipe can be opened and edited later and can be found by the AI assistant. Uploading or saving a recipe must never create inventory, purchase, or sales transactions. Recipe-to-product matching is optional metadata only; any future stock/production action requires its own explicit confirmation and audited workflow.

The first release should support image files (JPEG, PNG, WebP) and Arabic/English recipes. Do not promise accurate handwritten recognition. No public sharing, community recipes, nutrition calculations, automatic unit conversion, or production/inventory consumption in v1.

## Fit with this repository

- API entry point is `server/supabase/api.ts`; authenticate and resolve the tenant there, as for other APIs.
- User-authorized database access uses the request user's Supabase JWT and RLS. Do not use the service-role key for normal recipe CRUD.
- The app's operational records currently use tenant-scoped `app_records`; keep the first recipe release in that store rather than introducing an unrelated persistence pattern.
- Private original uploads use Supabase Storage, not JSON/base64 in `app_records`. The existing `documents` bucket convention can be reused only if its policies and lifecycle are verified; otherwise create a dedicated private `recipe-images` bucket in a migration/setup script.
- OCR adapter is `server/intake/ocrEngine.ts`, with Arabic/English local Tesseract and optional HTTP providers. OCR supplies text, confidence, and geometry, not recipe structure.
- The existing `/api/agent` assistant is a read/query surface; recipe lookup should be added through a scoped read tool after the recipe APIs exist. It must not save or alter a recipe from natural language without user confirmation.

## Domain model (v1)

Store records in `app_records` under a new `recipes` collection. Use a versioned, validated JSON contract; never persist an unvalidated model response as the canonical record.

```ts
interface RecipeRecordV1 {
  schemaVersion: 1;
  id: string;                 // UUID generated server-side
  title: string;              // required, bounded (1..160)
  description?: string;       // bounded
  servings?: number;          // positive, bounded
  prepMinutes?: number;
  cookMinutes?: number;
  ingredients: Array<{
    id: string;
    name: string;             // verbatim/corrected display name
    quantityText?: string;    // preserve original e.g. "نصف كوب"
    amount?: number;          // only when unambiguous
    unit?: string;            // only when unambiguous; don't infer silently
    notes?: string;
    productId?: string;       // optional, tenant-local link; no stock effect
    confidence?: number;      // extraction provenance, 0..1
  }>;
  steps: Array<{ id: string; text: string; confidence?: number }>;
  tags: string[];
  imagePaths: string[];      // storage object paths, never public URLs
  source: { kind: 'photo' | 'manual'; uploadedAt?: string; ocrEngine?: string };
  extraction?: { status: 'reviewed'; language: string; warnings: string[] };
  createdAt: string;
  updatedAt: string;
}
```

Collection records already have `tenant_id`, `record_id`, timestamps, and RLS. Keep arrays bounded (e.g. 100 ingredients, 100 steps, 10 images, 20 tags) and each string length bounded. `record_id` equals `id`. Record extraction provenance, but do not keep unnecessary OCR dumps indefinitely. If future search volume or reporting requires relational querying, migrate behind the same repository interface to normalized `recipes`, `recipe_ingredients`, and `recipe_steps`; don't dual-write in v1.

## Upload and extraction lifecycle

Treat an upload as a temporary draft, not as a saved recipe. Recommended API lifecycle:

1. `POST /api/recipes/uploads` — authenticated writer; validate MIME, actual file signature, size (start with 10 MiB per image), image dimensions, rate limit, and tenant quota. Generate opaque tenant-scoped object key. Issue a short-lived signed upload URL or accept a streamed upload server-side; never accept arbitrary storage paths from client.
2. Client uploads to private storage. Restrict bucket MIME/size, disable public access, and use random object names. Do not log image bytes or signed URLs.
3. `POST /api/recipes/extract` — authenticated; body contains only the server-issued upload token/object key plus request id. Verify it belongs to this user/tenant, is recent, and is an image. Read object through server-authorized storage, normalize orientation/size, run OCR cascade and pass text (and image when available) to a structured extraction provider. Reuse configured OCR / AI providers; do not hardcode a vendor key in browser.
4. Model output is a **candidate**. Validate with a strict Zod schema and bounds; reject malformed output. Keep uncertain quantities as `quantityText`, preserve source wording, attach warnings/confidence, and do not manufacture missing ingredients or steps. If OCR is empty/provider unavailable, provide retry/manual entry path and say why.
5. Return candidate to browser for an editable review form. Do not save the recipe record automatically. Show original photo beside extracted fields and mark low-confidence items; allow image rotation/re-upload and manual creation.
6. `POST /api/recipes` — explicit Save action with `Idempotency-Key`; server validates complete record and performs tenant-scoped create. Then mark upload draft consumed. Save failures retain draft for retry; retries must not create duplicates.
7. `GET /api/recipes`, `GET /api/recipes/:id`, `PUT /api/recipes/:id`, `DELETE /api/recipes/:id` — tenant scoped, role-aware. Delete removes database references and schedules private storage cleanup; asynchronous cleanup must be retryable.

Use the existing app's auth helpers and request-size protections. Reuse existing idempotency conventions. For updates, use an `updatedAt`/revision precondition or the app's versioned commit mechanism so concurrent edits don't silently overwrite each other.

### Draft record / cleanup

Do not place unreviewed model content in the saved `recipes` collection. Either hold the candidate in short-lived client state and use an upload token, or store a server-side draft in a separate `recipe_upload_drafts` collection with a strict TTL and state machine (`uploaded → extracting → ready_for_review → consumed` / `failed`). Server-side drafts are preferable for retry and multi-photo flows, but require scheduled cleanup. Delete abandoned draft images after a short retention window (e.g. 24 hours); delete saved images only after successful recipe deletion. Storage cleanup failure must not resurrect a deleted recipe.

## Security, tenancy, privacy

- Every read/write checks authenticated tenant membership. Tenant ID is derived from verified server context, never trusted from body/query/object path.
- Use RLS for database rows and Storage policies for tenant-scoped object keys. Test cross-tenant access explicitly, including signed URLs and abandoned upload keys.
- Restrict endpoint roles: read for viewer+, create/update for writer+, delete for manager+ (match actual `canWrite`/`canManage` role mapping).
- Limit upload size, file count, decoded pixel dimensions, extraction duration, provider calls/user, and retained drafts. Inspect file signatures rather than trusting extension or browser MIME.
- Treat image text and OCR output as untrusted input. It may contain prompt injection; delimit it as quoted source material and instruct extraction model to extract only recipe fields. Never let image content select tools, execute actions, or override system policy.
- Do not send tenant data to an external model unless the deployment's configured provider and privacy policy allow it. Keep API keys server-side; expose only provider availability and actionable generic errors.
- Avoid storing raw model prompts/responses in logs. Record audit events for create/update/delete and extraction status without including recipe contents or image URLs.

## AI and OCR boundary

Use a replaceable `RecipeExtractor` interface, separate from the invoice parser:

```ts
interface RecipeExtractor {
  extract(input: { images: Uint8Array[]; ocrText?: string; language: 'ar'|'en'|'mixed' }):
    Promise<{ candidate: RecipeCandidate; warnings: string[]; provider: string }>;
}
```

The default strategy: preprocess image → OCR in Arabic/English → structured extraction from OCR text, with optional vision input for layout/handwriting when a configured vision provider supports it. Keep provider selection behind env/config; deterministic parser/manual fallback must work without an AI key. Recipe-specific prompt/schema tests should cover Arabic ingredient lines, fractions, optional ingredients, numbered steps, multi-column layouts, no recipe detected, OCR garbage, and adversarial text. A model's numeric amount/unit is accepted only if clearly supported by source; preserve the literal text otherwise.

## UI architecture

Add a `RecipesPage` under authenticated navigation and a recipe detail/edit view. Upload wizard states: select/capture → uploading → extracting → review → saving → saved/error. Include camera capture on mobile, multi-image order, progress/cancel/retry, image preview, editable ingredient and step rows, servings/time fields, language/RTL support, and clear “Save recipe” confirmation. Empty/error states should allow manual recipe creation. On save, show the persisted recipe detail, not merely “upload complete.” Keep accessibility (keyboard editing, labels, focus management) and responsive layout consistent with current pages.

## API modules

Keep routing thin in `server/supabase/api.ts` and place behavior in dedicated modules:

- `server/recipes/http.ts`: route parsing, validation responses, auth/role gates.
- `server/recipes/repository.ts`: tenant-scoped app-record persistence and concurrency/idempotency.
- `server/recipes/uploads.ts`: storage operations, upload-token ownership, cleanup.
- `server/recipes/extractor.ts`: candidate extraction/provider interface and schema validation.
- `src/recipes/types.ts`, `src/recipes/schema.ts`: shared DTO and pure validation; do not import server modules into browser.

Response envelopes should follow local API patterns, return stable machine-readable error codes (`INVALID_IMAGE`, `UPLOAD_EXPIRED`, `EXTRACTION_UNAVAILABLE`, `NO_RECIPE_FOUND`, `VALIDATION_FAILED`, `VERSION_CONFLICT`), and never leak provider internals/secrets.

## Delivery plan and acceptance gates

### Phase 0 — decisions and platform checks
- Confirm recipe library is tenant-private and that Supabase Storage is available/configured in each deployment.
- Verify bucket policies, upload size ceilings, allowed image types, retention/backup policy, provider privacy, and expected monthly OCR/model cost.
- Confirm role capabilities and whether camera capture + multi-photo are v1 requirements.

### Phase 1 — domain and persistence
- Add typed recipe DTO/schema, repository, API CRUD, idempotency/concurrency, Storage bucket/policies, and migration/setup instructions.
- Add authorization tests before UI. Establish that no route touches inventory repositories/transactions.

### Phase 2 — upload and candidate extraction
- Add upload token flow, MIME/signature/dimension validation, cleanup and draft TTL.
- Implement OCR + structured `RecipeExtractor` adapter with provider-off behavior; do not claim model extraction works unless configured.
- Test failures, retries, limits, malicious content, and Arabic/English fixture images/text.

### Phase 3 — review UX and save
- Add upload/review/manual entry, editable fields, uncertainty warnings, save and detail screens.
- Persist only after user action; verify refresh/reopen shows the exact saved recipe and image.

### Phase 4 — assistant discovery
- Add a read-only, tenant-scoped recipe search endpoint/tool to the AI assistant. Return recipe links/details only from the current tenant. Do not add autonomous create/delete or stock deduction.
- Add opt-in explicit “save this as a recipe” interaction only in a later release, with review and confirmation.

### Phase 5 — rollout
- Feature flag per environment/tenant; monitor upload/extraction errors, latency, cost, abandonment and user corrections without logging recipe text/images.
- Roll out internally, then a small tenant cohort. Have a rollback that disables upload/extraction while preserving manual recipe CRUD and already-saved data.

### Release acceptance
- Authenticated tenant A cannot read/write tenant B recipes or images through APIs, direct object URLs, signed links, guessed IDs, or stale upload tokens.
- Invalid/oversized/non-image input is rejected before extraction; provider outage offers retry/manual entry and never fabricates a saved recipe.
- User must review and explicitly save; candidate edits round-trip exactly, duplicate retries are idempotent, concurrent updates return a conflict.
- Saved recipe survives reload and is available only to the owning tenant; delete removes its image eventually and is retryable.
- Arabic/English and RTL have tests; OCR/model confidence never bypasses review.
- Recipe operations produce no inventory movement, invoice, or financial record.
- `npm run lint`, relevant unit/API tests, production build, and security/RLS integration tests pass.

## Decisions intentionally left open

1. Storage retention for original photos and whether to keep them attached permanently (recommended default: keep for user verification, private, deletable).
2. Which structured extraction provider is approved for recipe content and its privacy/cost requirements. Tesseract itself is OCR only.
3. Quota/retention values and plan limits; keep configurable rather than embedding in UI.
4. Product matching semantics; v1 should keep it optional and non-mutating.
