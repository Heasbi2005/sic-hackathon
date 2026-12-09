import { randomUUID } from 'node:crypto';
import { extractRecipeCandidate } from './extractor';
import type { AuthedCtx } from '../supabase/auth';
import { canManage, canWrite, json } from '../supabase/auth';
import { deleteRecord, getRecord, listRecords, putRecord } from '../supabase/store';

const COLLECTION = 'recipes';
const MAX_ITEMS = 100;
const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

function validateRecipe(value: any, partial = false): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'invalid_recipe';
  if (!partial || value.title !== undefined) if (!text(value.title, 160)) return 'invalid_title';
  if (value.description !== undefined && (typeof value.description !== 'string' || value.description.length > 2000)) return 'invalid_description';
  if (value.servings !== undefined && (!Number.isFinite(value.servings) || value.servings <= 0 || value.servings > 10000)) return 'invalid_servings';
  for (const field of ['prepMinutes', 'cookMinutes']) if (value[field] !== undefined && (!Number.isInteger(value[field]) || value[field] < 0 || value[field] > 10000)) return `invalid_${field}`;
  if (!partial || value.ingredients !== undefined) {
    if (!Array.isArray(value.ingredients) || value.ingredients.length > MAX_ITEMS || !value.ingredients.every((x: any) => x && text(x.name, 240) && (x.quantityText === undefined || (typeof x.quantityText === 'string' && x.quantityText.length <= 120)))) return 'invalid_ingredients';
  }
  if (!partial || value.steps !== undefined) {
    if (!Array.isArray(value.steps) || value.steps.length > MAX_ITEMS || !value.steps.every((x: any) => x && text(x.text, 2000))) return 'invalid_steps';
  }
  if (value.tags !== undefined && (!Array.isArray(value.tags) || value.tags.length > 20 || !value.tags.every((x: any) => text(x, 40)))) return 'invalid_tags';
  return null;
}

/** Tenant-scoped recipe library. Records are drafts only when the user explicitly saves. */
export async function handleRecipes(ctx: AuthedCtx, body: any): Promise<Response | null> {
  const { method, path } = ctx;
  if (!path.startsWith('/api/recipes')) return null;
  const suffix = path.slice('/api/recipes'.length).replace(/^\/+|\/+$/g, '');
  if (suffix.includes('/')) return json({ error: 'not_found' }, 404);
  if (method === 'POST' && suffix === 'extract') {
    if (!canWrite(ctx.role)) return json({ success: false, error: { code: 'forbidden' } }, 403);
    if (typeof body?.base64 !== 'string' || body.base64.length < 16 || body.base64.length > 6_000_000) return json({ success: false, error: { code: 'invalid_image' } }, 400);
    const mime = String(body.mimeType || '').toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) return json({ success: false, error: { code: 'unsupported_image_type' } }, 415);
    let bytes: Buffer;
    try {
      const encoded = body.base64.replace(/^data:[^;]+;base64,/, '');
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error('bad base64');
      const raw = Buffer.from(encoded, 'base64');
      if (raw.length > 4_500_000) throw new Error('too large');
      const sharpModule = await import('sharp');
      const sharp = sharpModule.default;
      const image = sharp(raw, { failOn: 'error', limitInputPixels: 40_000_000 });
      const metadata = await image.metadata();
      const detected = metadata.format === 'jpeg' ? 'image/jpeg' : metadata.format === 'png' ? 'image/png' : metadata.format === 'webp' ? 'image/webp' : '';
      if (!detected || detected !== mime || !metadata.width || !metadata.height) throw new Error('invalid image signature');
      bytes = await sharp(raw, { failOn: 'error', limitInputPixels: 40_000_000 }).rotate().resize({ width: 3000, height: 3000, fit: 'inside', withoutEnlargement: true }).webp({ quality: 88 }).toBuffer();
    } catch {
      return json({ success: false, error: { code: 'invalid_image', message: 'The image is invalid, unsupported, or too large.' } }, 400);
    }
    let candidate;
    try { candidate = await extractRecipeCandidate(bytes, 'image/webp'); }
    catch (error: any) {
      const code = error?.message === 'no_recipe_detected' ? 'no_recipe_detected' : error?.message === 'recipe_extractor_not_configured' ? 'extraction_unavailable' : 'extraction_failed';
      return json({ success: false, error: { code, message: code === 'no_recipe_detected' ? 'No readable recipe was found. Try another photo or enter it manually.' : code === 'extraction_unavailable' ? 'Recipe photo reading is not configured on this server.' : 'Could not read this photo. Please retry or enter the recipe manually.' } }, code === 'extraction_unavailable' ? 503 : 422);
    }
    const draftId = randomUUID();
    const objectPath = `${ctx.tenant.id}/${draftId}.webp`;
    const { error: uploadError } = await ctx.db.storage.from('recipe-images').upload(objectPath, bytes, { contentType: 'image/webp', upsert: false });
    if (uploadError) return json({ success: false, error: { code: 'image_storage_failed', message: 'Could not store the private recipe photo.' } }, 503);
    const draft = { schemaVersion: 1, id: draftId, imagePaths: [objectPath], expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), createdAt: new Date().toISOString(), state: 'ready_for_review' };
    try { await putRecord(ctx.db, ctx.tenant.id, 'recipeUploadDrafts', draftId, draft); }
    catch (error) { await ctx.db.storage.from('recipe-images').remove([objectPath]); throw error; }
    return json({ success: true, draftId, candidate, imagePath: objectPath });
  }
  if (method === 'GET' && !suffix) {
    const records = await listRecords(ctx.db, ctx.tenant.id, COLLECTION);
    return json({ success: true, recipes: records.filter((r: any) => r?.schemaVersion === 1).sort((a: any, b: any) => String(b.updatedAt).localeCompare(String(a.updatedAt))) });
  }
  if (!canWrite(ctx.role)) return json({ success: false, error: { code: 'forbidden' } }, 403);
  if (method === 'POST' && !suffix) {
    const error = validateRecipe(body);
    if (error) return json({ success: false, error: { code: 'validation_failed', field: error } }, 400);
    let draft: any = null;
    if (body.draftId !== undefined) {
      if (typeof body.draftId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.draftId)) return json({ success: false, error: { code: 'invalid_upload_draft' } }, 400);
      draft = await getRecord(ctx.db, ctx.tenant.id, 'recipeUploadDrafts', body.draftId);
      if (!draft || draft.state !== 'ready_for_review' || Date.parse(draft.expiresAt) < Date.now()) return json({ success: false, error: { code: 'upload_draft_expired' } }, 410);
    }
    const id = randomUUID();
    const now = new Date().toISOString();
    const recipe = { schemaVersion: 1, id, title: body.title.trim(), description: body.description?.trim() || '', servings: body.servings, prepMinutes: body.prepMinutes, cookMinutes: body.cookMinutes, ingredients: body.ingredients, steps: body.steps, tags: body.tags || [], imagePaths: draft?.imagePaths || [], source: { kind: draft ? 'photo' as const : 'manual' as const, ...(draft ? { uploadedAt: draft.createdAt, ocrEngine: 'recipe-vision' } : {}) }, createdAt: now, updatedAt: now };
    await putRecord(ctx.db, ctx.tenant.id, COLLECTION, id, recipe);
    if (draft) await putRecord(ctx.db, ctx.tenant.id, 'recipeUploadDrafts', draft.id, { ...draft, state: 'consumed', recipeId: id, consumedAt: now });
    return json({ success: true, recipe }, 201);
  }
  if (!suffix) return json({ error: 'method_not_allowed' }, 405);
  const id = decodeURIComponent(suffix);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'not_found' }, 404);
  const current = await getRecord(ctx.db, ctx.tenant.id, COLLECTION, id);
  if (!current || current.schemaVersion !== 1) return json({ error: 'not_found' }, 404);
  if (method === 'GET') return json({ success: true, recipe: current });
  if (method === 'PUT') {
    const validation = validateRecipe(body);
    if (validation) return json({ success: false, error: { code: 'validation_failed', field: validation } }, 400);
    const expected = ctx.request.headers.get('If-Match');
    if (expected && expected !== current.updatedAt) return json({ success: false, error: { code: 'version_conflict' } }, 409);
    const recipe = { ...current, title: body.title.trim(), description: body.description?.trim() || '', servings: body.servings, prepMinutes: body.prepMinutes, cookMinutes: body.cookMinutes, ingredients: body.ingredients, steps: body.steps, tags: body.tags || [], updatedAt: new Date().toISOString() };
    await putRecord(ctx.db, ctx.tenant.id, COLLECTION, id, recipe);
    return json({ success: true, recipe });
  }
  if (method === 'DELETE') {
    if (!canManage(ctx.role)) return json({ success: false, error: { code: 'forbidden' } }, 403);
    await deleteRecord(ctx.db, ctx.tenant.id, COLLECTION, id);
    const imagePaths = Array.isArray((current as any).imagePaths) ? (current as any).imagePaths.filter((p: unknown) => typeof p === 'string' && p.startsWith(`${ctx.tenant.id}/`)) : [];
    if (imagePaths.length) {
      const { error } = await ctx.db.storage.from('recipe-images').remove(imagePaths);
      if (error) return json({ success: true, warning: 'image_cleanup_pending' });
    }
    return json({ success: true });
  }
  return json({ error: 'method_not_allowed' }, 405);
}
