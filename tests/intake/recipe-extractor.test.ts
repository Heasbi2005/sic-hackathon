import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRecipeCandidate } from '../../server/recipes/extractor';

test('recipe extraction parses fields while preserving original quantity wording', () => {
  const candidate = parseRecipeCandidate(JSON.stringify({
    title: 'كشري', servings: '4', ingredients: [{ name: 'عدس', quantityText: 'نصف كوب', confidence: 0.8 }, 'أرز'],
    steps: [{ text: 'اغسل العدس', confidence: 0.9 }], tags: ['مصري'],
  }));
  assert.equal(candidate.title, 'كشري');
  assert.equal(candidate.servings, undefined, 'string numerals must not be silently coerced');
  assert.equal(candidate.ingredients[0].quantityText, 'نصف كوب');
  assert.equal(candidate.ingredients[1].name, 'أرز');
  assert.equal(candidate.steps[0].text, 'اغسل العدس');
});

test('non-recipe and malformed model responses are rejected, not turned into empty saved records', () => {
  assert.throws(() => parseRecipeCandidate('{bad json'));
  assert.throws(() => parseRecipeCandidate(JSON.stringify({ title: 'Not a recipe', ingredients: [], steps: [] })), /no_recipe_detected/);
});
