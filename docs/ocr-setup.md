# OCR setup

The application now includes `tesseract.js`, the Arabic and English traineddata packages, and its server-side OCR adapter. The default engine is `auto`: it tries local Tesseract first and then any configured HTTP OCR engines. The default language data is Arabic + English (`ara+eng`). No native Tesseract executable or runtime model download is required for the in-process engine.

## Configure

```env
INTAKE_OCR_ENGINE=auto
INTAKE_OCR_LANG=ara+eng
INTAKE_OCR_TIMEOUT_MS=20000
```

`npm install` runs `scripts/prepare-ocr-models.mjs`, which assembles the npm-distributed traineddata in `node_modules/.cache/tesseract-data`; the generated cache is not committed. Deployments that skip lifecycle scripts must run `npm run postinstall` explicitly. To use a different local traineddata directory, set `INTAKE_OCR_LANG_PATH`. For a self-hosted external OCR service:

```env
INTAKE_OCR_ENGINE=http
INTAKE_OCR_URL=https://your-internal-ocr.example/ocr
INTAKE_OCR_API_KEY=...
```

The HTTP contract and runnable reference service are documented in `scripts/ocr-service.example.mjs`. The example requires Node and can be started with `OCR_LANG=ara+eng node scripts/ocr-service.example.mjs` after installing `tesseract.js` in the service environment.

## Scope and safety

OCR returns transcribed text, word boxes, and confidence values; the existing intake pipeline uses those to build invoice drafts for human review. OCR does not understand arbitrary recipe semantics, create recipe records, or save recipe photos as recipes. This repository currently has no recipe entity/workflow, so recipe photo upload and persistence need a separate feature (recipe schema/storage, structured ingredient/step extraction, and a review-and-save UI). Do not treat OCR text as a verified recipe or inventory change.

Tesseract improves text extraction but cannot guarantee accurate recognition, especially for handwritten notes, low-resolution photos, or unusual layouts. Keep the review step in place.
