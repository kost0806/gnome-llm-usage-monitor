// Which providers are shown and fetched, and which one the limit trend follows.
// Pure functions: no gi:// imports, so they can be unit-tested with plain node
// (see tests/providers.test.js).
//
// Stored in GSettings keys `enabled-providers` and `trend-provider`
// (schemas/*.gschema.xml).

export const PROVIDER_KEYS = Object.freeze(['claude', 'codex']);

function canonical(keys) {
    return PROVIDER_KEYS.filter(key => keys.includes(key));
}

// Settings value → known keys in canonical order. Nothing usable → all, so a
// broken setting never leaves an empty panel button that cannot be clicked.
export function normalizeEnabled(keys) {
    const enabled = Array.isArray(keys) ? canonical(keys) : [];
    return enabled.length > 0 ? enabled : [...PROVIDER_KEYS];
}

// → new enabled list with `key` switched on/off. Switching off the last
// enabled provider is refused: the list comes back unchanged.
export function setProviderEnabled(enabled, key, isOn) {
    const current = canonical(enabled);
    const next = canonical(isOn ? [...current, key] : current.filter(k => k !== key));
    return next.length > 0 ? next : current;
}

// Provider the "한도 추이" block follows: the chosen one while it is enabled,
// otherwise the first enabled provider.
export function resolveTrendProvider(chosen, enabled) {
    return enabled.includes(chosen) ? chosen : enabled[0];
}
