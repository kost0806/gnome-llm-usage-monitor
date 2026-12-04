import {test} from 'node:test';
import assert from 'node:assert/strict';

import {
    PROVIDER_KEYS,
    normalizeEnabled,
    resolveTrendProvider,
    setProviderEnabled,
} from '../ai-usage@local/lib/providers.js';

test('normalizeEnabled keeps known keys in canonical order without duplicates', () => {
    assert.deepEqual(normalizeEnabled(['codex', 'claude', 'codex']), ['claude', 'codex']);
    assert.deepEqual(normalizeEnabled(['codex']), ['codex']);
    assert.deepEqual(normalizeEnabled(['gemini', 'claude']), ['claude']);
});

test('normalizeEnabled falls back to every provider when nothing usable is set', () => {
    assert.deepEqual(normalizeEnabled([]), [...PROVIDER_KEYS]);
    assert.deepEqual(normalizeEnabled(['gemini']), [...PROVIDER_KEYS]);
    assert.deepEqual(normalizeEnabled(null), [...PROVIDER_KEYS]);
    assert.deepEqual(normalizeEnabled('claude'), [...PROVIDER_KEYS]);
});

test('setProviderEnabled switches one provider off and back on', () => {
    const onlyClaude = setProviderEnabled(['claude', 'codex'], 'codex', false);
    assert.deepEqual(onlyClaude, ['claude']);
    assert.deepEqual(setProviderEnabled(onlyClaude, 'codex', true), ['claude', 'codex']);
});

test('setProviderEnabled refuses to switch off the last provider', () => {
    assert.deepEqual(setProviderEnabled(['codex'], 'codex', false), ['codex']);
});

test('setProviderEnabled ignores unknown keys and repeated switches', () => {
    assert.deepEqual(setProviderEnabled(['claude'], 'gemini', true), ['claude']);
    assert.deepEqual(setProviderEnabled(['claude'], 'claude', true), ['claude']);
    assert.deepEqual(setProviderEnabled(['claude'], 'codex', false), ['claude']);
});

test('setProviderEnabled does not mutate its input', () => {
    const enabled = ['claude', 'codex'];
    setProviderEnabled(enabled, 'claude', false);
    assert.deepEqual(enabled, ['claude', 'codex']);
});

test('resolveTrendProvider follows the chosen provider while it is enabled', () => {
    assert.equal(resolveTrendProvider('codex', ['claude', 'codex']), 'codex');
    assert.equal(resolveTrendProvider('codex', ['claude']), 'claude');
    assert.equal(resolveTrendProvider('gemini', ['codex']), 'codex');
    assert.equal(resolveTrendProvider('', ['claude', 'codex']), 'claude');
});
