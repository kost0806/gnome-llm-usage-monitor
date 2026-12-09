// Daily usage/limit samples per provider, for the limit-trend chart. Pure
// functions: no gi:// imports, so they can be unit-tested with plain node.
// Reading and writing the file is historyStore.js.
//
// Shape (persisted as JSON):
//   {version: 1, providers: {claude: {'2026-12': {'3': {used: 41.2, limit: 200}}}}}
// One sample per day of the month: the last value fetched that day. Only the
// current and the previous KEEP_MONTHS - 1 months are kept.

export const HISTORY_VERSION = 1;
export const KEEP_MONTHS = 3;

function isAmount(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function emptyHistory() {
    return {version: HISTORY_VERSION, providers: {}};
}

// Calendar month of `date` in local time: '2026-12'.
export function cycleKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

// Months kept around `now`: the KEEP_MONTHS most recent, none in the future
// (a clock that was once wrong must not pin a sample forever).
function keptCycleKeys(now) {
    return new Set(Array.from({length: KEEP_MONTHS},
        (_, back) => cycleKey(new Date(now.getFullYear(), now.getMonth() - back, 1))));
}

function parseSample(value) {
    if (!isPlainObject(value) || !isAmount(value.used))
        return null;
    return {used: value.used, limit: isAmount(value.limit) ? value.limit : null};
}

function parseCycle(value) {
    if (!isPlainObject(value))
        return null;
    const days = Object.entries(value)
        .filter(([day]) => /^([1-9]|[12]\d|3[01])$/.test(day))
        .map(([day, sample]) => [day, parseSample(sample)])
        .filter(([, sample]) => sample !== null);
    return days.length > 0 ? Object.fromEntries(days) : null;
}

// Untrusted file contents → history. Anything malformed is dropped, never thrown.
export function parseHistory(json) {
    if (!isPlainObject(json) || json.version !== HISTORY_VERSION || !isPlainObject(json.providers))
        return emptyHistory();
    const providers = {};
    for (const [provider, cycles] of Object.entries(json.providers)) {
        if (!isPlainObject(cycles))
            continue;
        const parsed = Object.entries(cycles)
            .filter(([key]) => /^\d{4}-\d{2}$/.test(key))
            .map(([key, days]) => [key, parseCycle(days)])
            .filter(([, days]) => days !== null);
        if (parsed.length > 0)
            providers[provider] = Object.fromEntries(parsed);
    }
    return {version: HISTORY_VERSION, providers};
}

// → history with `usage` ({used, limit}) as `provider`'s sample for the day of
// `date`, and months older than KEEP_MONTHS dropped. Returns `history` itself
// when nothing changed, so the caller can skip writing the file.
export function recordSample(history, provider, date, usage) {
    if (!usage || !isAmount(usage.used))
        return history;
    const sample = {used: usage.used, limit: isAmount(usage.limit) ? usage.limit : null};
    const key = cycleKey(date);
    const day = String(date.getDate());
    const cycles = history.providers[provider] ?? {};
    const previous = cycles[key]?.[day];
    const kept = keptCycleKeys(date);
    const isStale = Object.keys(cycles).some(k => !kept.has(k));
    if (previous && previous.used === sample.used && previous.limit === sample.limit && !isStale)
        return history;

    const nextCycles = Object.fromEntries(Object.entries({...cycles, [key]: {...cycles[key], [day]: sample}})
        .filter(([k]) => kept.has(k)));
    return {...history, providers: {...history.providers, [provider]: nextCycles}};
}

// → [{day, used, limit}] recorded for `provider` in month `key`, by day.
export function cycleSamples(history, provider, key) {
    const days = history.providers[provider]?.[key] ?? {};
    return Object.entries(days)
        .map(([day, sample]) => ({day: Number(day), ...sample}))
        .sort((a, b) => a.day - b.day);
}
