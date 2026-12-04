import {test} from 'node:test';
import assert from 'node:assert/strict';

import {
    HISTORY_VERSION,
    cycleKey,
    cycleSamples,
    emptyHistory,
    parseHistory,
    recordSample,
} from '../ai-usage@local/lib/history.js';

const DEC_4 = new Date(2026, 11, 4, 10, 30);

test('cycleKey is the local calendar month', () => {
    assert.equal(cycleKey(DEC_4), '2026-12');
    assert.equal(cycleKey(new Date(2027, 0, 1, 0, 5)), '2027-01');
});

test('recordSample stores one sample per day, the last one fetched', () => {
    let history = recordSample(emptyHistory(), 'claude', DEC_4, {used: 10, limit: 200, resetsAt: null});
    history = recordSample(history, 'claude', new Date(2026, 11, 4, 18), {used: 14.5, limit: 250});
    history = recordSample(history, 'claude', new Date(2026, 11, 5, 9), {used: 20, limit: 250});
    assert.deepEqual(history.providers.claude, {
        '2026-12': {'4': {used: 14.5, limit: 250}, '5': {used: 20, limit: 250}},
    });
});

test('recordSample returns the same object when nothing changed', () => {
    const history = recordSample(emptyHistory(), 'codex', DEC_4, {used: 300, limit: 5875});
    assert.equal(recordSample(history, 'codex', DEC_4, {used: 300, limit: 5875}), history);
    assert.equal(recordSample(history, 'codex', DEC_4, null), history);
    assert.equal(recordSample(history, 'codex', DEC_4, {used: null, limit: 5875}), history);
});

test('recordSample keeps the limit as null when it is unknown', () => {
    const history = recordSample(emptyHistory(), 'claude', DEC_4, {used: 3, limit: null});
    assert.deepEqual(cycleSamples(history, 'claude', '2026-12'), [{day: 4, used: 3, limit: null}]);
});

test('recordSample keeps three months and drops older or future ones', () => {
    const stored = parseHistory({
        version: HISTORY_VERSION,
        providers: {claude: {
            '2026-09': {'30': {used: 1, limit: 2}},
            '2026-10': {'31': {used: 3, limit: 4}},
            '2026-11': {'30': {used: 5, limit: 6}},
            '2027-05': {'1': {used: 7, limit: 8}},
        }},
    });
    const history = recordSample(stored, 'claude', DEC_4, {used: 9, limit: 10});
    assert.deepEqual(Object.keys(history.providers.claude).sort(), ['2026-10', '2026-11', '2026-12']);
});

test('recordSample prunes even when today\'s sample is unchanged', () => {
    const today = recordSample(emptyHistory(), 'claude', DEC_4, {used: 9, limit: 10});
    const stale = {...today, providers: {claude: {...today.providers.claude, '2026-01': {'1': {used: 1, limit: 1}}}}};
    const history = recordSample(stale, 'claude', DEC_4, {used: 9, limit: 10});
    assert.notEqual(history, stale);
    assert.deepEqual(Object.keys(history.providers.claude), ['2026-12']);
});

test('recordSample does not mutate its input and leaves other providers alone', () => {
    const before = recordSample(emptyHistory(), 'codex', DEC_4, {used: 1, limit: 2});
    const snapshot = JSON.stringify(before);
    const after = recordSample(before, 'claude', DEC_4, {used: 3, limit: 4});
    assert.equal(JSON.stringify(before), snapshot);
    assert.deepEqual(after.providers.codex, before.providers.codex);
});

test('cycleSamples sorts by day and is empty for unknown months', () => {
    const history = parseHistory({
        version: HISTORY_VERSION,
        providers: {claude: {'2026-12': {'10': {used: 5, limit: 9}, '2': {used: 1, limit: 9}}}},
    });
    assert.deepEqual(cycleSamples(history, 'claude', '2026-12').map(s => s.day), [2, 10]);
    assert.deepEqual(cycleSamples(history, 'claude', '2026-11'), []);
    assert.deepEqual(cycleSamples(history, 'codex', '2026-12'), []);
});

test('parseHistory drops malformed parts instead of throwing', () => {
    assert.deepEqual(parseHistory(null), emptyHistory());
    assert.deepEqual(parseHistory([]), emptyHistory());
    assert.deepEqual(parseHistory({version: 99, providers: {}}), emptyHistory());
    const history = parseHistory({
        version: HISTORY_VERSION,
        providers: {
            claude: {
                '2026-12': {
                    '1': {used: 1, limit: 200},
                    '2': {used: -1, limit: 200},
                    '3': {used: '4', limit: 200},
                    '4': {used: 5, limit: 'x'},
                    '32': {used: 6, limit: 200},
                    'x': {used: 7, limit: 200},
                },
                'bad-key': {'1': {used: 1, limit: 1}},
                '2026-11': {'1': null},
            },
            codex: 'nope',
        },
    });
    assert.deepEqual(history, {
        version: HISTORY_VERSION,
        providers: {claude: {'2026-12': {'1': {used: 1, limit: 200}, '4': {used: 5, limit: null}}}},
    });
});

test('parseHistory reads back what recordSample wrote', () => {
    const history = recordSample(emptyHistory(), 'claude', DEC_4, {used: 12.34, limit: 200});
    assert.deepEqual(parseHistory(JSON.parse(JSON.stringify(history))), history);
});
