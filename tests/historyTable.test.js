import {test} from 'node:test';
import assert from 'node:assert/strict';

import {
    changeText,
    historyMonths,
    historyRows,
    historySummary,
    monthLength,
    monthSamples,
    monthTitle,
    previousLimit,
    recordedDaysText,
    rowTexts,
    summaryTexts,
} from '../ai-usage@local/lib/historyTable.js';

const DEC_10 = new Date(2026, 11, 10, 15);

function sample(used, limit) {
    return {used, limit};
}

const HISTORY = {
    version: 1,
    providers: {
        claude: {
            '2026-10': {'30': sample(140, 150)},
            '2026-11': {'1': sample(5, 150), '18': sample(141.75, 200), '30': sample(190, 200)},
            '2026-12': {
                '1': sample(18.2, 200),
                '2': sample(38.5, 200),
                '4': sample(79.2, 200),
                '5': sample(98.2, 300),
                '9': sample(170.1, 400),
                '10': sample(150, 400), // replaced by the live value
            },
        },
    },
};

test('historyMonths lists the recorded months up to this one, oldest first', () => {
    assert.deepEqual(historyMonths(HISTORY, 'claude', DEC_10), ['2026-10', '2026-11', '2026-12']);
    assert.deepEqual(historyMonths(HISTORY, 'codex', DEC_10), ['2026-12']);
    const future = {version: 1, providers: {codex: {'2027-01': {'1': sample(1, 10)}}}};
    assert.deepEqual(historyMonths(future, 'codex', DEC_10), ['2026-12']);
});

test('monthTitle reads a month key', () => {
    assert.equal(monthTitle('2026-12'), '2026년 12월');
    assert.equal(monthTitle('2027-01'), '2027년 1월');
});

test('monthSamples puts the live value in today and ignores later days', () => {
    const live = {used: 186.4, limit: 400};
    const samples = monthSamples(HISTORY, 'claude', '2026-12', DEC_10, live);
    assert.deepEqual(samples.map(s => s.day), [1, 2, 4, 5, 9, 10]);
    assert.deepEqual(samples.at(-1), {day: 10, used: 186.4, limit: 400});
});

test('monthSamples keeps the recorded today without a live value', () => {
    const samples = monthSamples(HISTORY, 'claude', '2026-12', DEC_10, null);
    // 170.1 on the 9th is above 150 on the 10th: the stale one goes.
    assert.deepEqual(samples.map(s => s.day), [1, 2, 4, 5, 10]);
});

test('monthSamples of a past month ignores the live value', () => {
    const samples = monthSamples(HISTORY, 'claude', '2026-11', DEC_10, {used: 1, limit: 1});
    assert.deepEqual(samples.map(s => s.day), [1, 18, 30]);
});

test('previousLimit is the last limit recorded before the month', () => {
    assert.equal(previousLimit(HISTORY, 'claude', '2026-12'), 200);
    assert.equal(previousLimit(HISTORY, 'claude', '2026-11'), 150);
    assert.equal(previousLimit(HISTORY, 'claude', '2026-10'), null);
    assert.equal(previousLimit(HISTORY, 'codex', '2026-12'), null);
});

test('historyRows lists days newest first, with gaps as missing rows', () => {
    const samples = [
        {day: 1, used: 18.2, limit: 200},
        {day: 2, used: 38.5, limit: 200},
        {day: 4, used: 79.2, limit: 200},
        {day: 5, used: 98.2, limit: 300},
    ];
    const rows = historyRows(samples, {lastDay: 6, today: 6, carriedLimit: 200});
    assert.deepEqual(rows.map(row => [row.day, row.kind]), [
        [6, 'missing'], [5, 'sample'], [4, 'sample'], [3, 'missing'], [2, 'sample'], [1, 'sample'],
    ]);
    const [, fifth, fourth, , , first] = rows;
    assert.equal(fifth.change, 100);
    assert.ok(Math.abs(fifth.daily - 19) < 1e-9);
    assert.equal(fifth.span, 1);
    assert.ok(Math.abs(fourth.daily - 40.7) < 1e-9);
    assert.equal(fourth.span, 2);
    assert.equal(fourth.change, null);
    assert.equal(first.daily, 18.2);
    assert.equal(first.span, 1);
    assert.equal(first.change, null);
    assert.equal(Math.round(fifth.percent), 33);
});

test('historyRows: the first record counts usage since the 1st and compares with the carried limit', () => {
    const rows = historyRows([{day: 3, used: 30, limit: 300}], {lastDay: 3, today: null, carriedLimit: 200});
    assert.equal(rows.length, 1);
    assert.equal(rows[0].span, 3);
    assert.equal(rows[0].daily, 30);
    assert.equal(rows[0].change, 100);
    assert.equal(rows[0].isToday, false);
});

test('historyRows marks today and handles missing limits', () => {
    const rows = historyRows([{day: 2, used: 5, limit: null}, {day: 3, used: 9, limit: 50}],
        {lastDay: 3, today: 3, carriedLimit: null});
    assert.equal(rows[0].isToday, true);
    assert.equal(rows[0].change, null); // nothing known to compare with
    assert.equal(rows[1].percent, null);
});

test('historyRows of nothing is empty', () => {
    assert.deepEqual(historyRows([], {lastDay: 10, today: 10, carriedLimit: null}), []);
});

test('historySummary totals the month', () => {
    const rows = historyRows([
        {day: 1, used: 10, limit: 200},
        {day: 4, used: 40, limit: 300},
        {day: 5, used: 50, limit: 250},
    ], {lastDay: 5, today: 5, carriedLimit: 100});
    const summary = historySummary(rows);
    assert.deepEqual(summary, {
        used: 50,
        dailyAverage: 10,
        limit: 250,
        increase: {count: 2, total: 200},
        decrease: {count: 1, total: 50},
    });
    assert.equal(historySummary([]), null);
});

test('rowTexts formats a sample row per provider', () => {
    const row = {day: 9, kind: 'sample', used: 170.1, daily: 50.1, span: 2, limit: 400, percent: 42.525,
        change: 100, isToday: false};
    assert.deepEqual(rowTexts('claude', 12, row), {
        date: '12월 9일',
        used: '$170.10',
        daily: '$50.10',
        span: '2일분',
        limit: '$400',
        percent: '43%',
        change: '증액 +$100',
        isIncrease: true,
    });
    const codex = rowTexts('codex', 12, {...row, change: -500, span: 1, isToday: true, limit: null, percent: null});
    assert.equal(codex.date, '12월 9일 (오늘)');
    assert.equal(codex.used, '170');
    assert.equal(codex.span, '');
    assert.equal(codex.limit, '—');
    assert.equal(codex.percent, '—');
    assert.equal(codex.change, '감액 -500');
    assert.equal(codex.isIncrease, false);
});

test('rowTexts of a missing day', () => {
    assert.deepEqual(rowTexts('claude', 12, {day: 7, kind: 'missing'}), {
        date: '12월 7일',
        note: '기록 없음',
    });
});

test('changeText signs the amount', () => {
    assert.equal(changeText('claude', 100), '+$100');
    assert.equal(changeText('claude', -25.5), '-$25.50');
    assert.equal(changeText('codex', 0), '0');
});

test('summaryTexts', () => {
    const texts = summaryTexts('claude', {
        used: 186.4, dailyAverage: 18.64, limit: 400,
        increase: {count: 2, total: 200}, decrease: {count: 0, total: 0},
    });
    assert.deepEqual(texts, {
        used: '$186.40',
        dailyAverage: '$18.64',
        limit: '$400',
        changes: '+$200 · 2회',
    });
    const none = summaryTexts('codex', {
        used: 100, dailyAverage: 10, limit: null,
        increase: {count: 0, total: 0}, decrease: {count: 1, total: 50},
    });
    assert.equal(none.limit, '—');
    assert.equal(none.changes, '감액 1회');
    const flat = summaryTexts('codex', {
        used: 0, dailyAverage: 0, limit: 10,
        increase: {count: 0, total: 0}, decrease: {count: 0, total: 0},
    });
    assert.equal(flat.changes, '없음');
});

test('recordedDaysText counts recorded days in the shown range', () => {
    const rows = [{kind: 'sample'}, {kind: 'missing'}, {kind: 'sample'}];
    assert.equal(recordedDaysText(rows), '기록 2일 / 3일');
});

test('monthLength counts the days of a month', () => {
    assert.equal(monthLength('2026-12'), 31);
    assert.equal(monthLength('2027-02'), 28);
    assert.equal(monthLength('2028-02'), 29);
});

test('historyRows of a past month runs to its last day', () => {
    const rows = historyRows([{day: 28, used: 10, limit: 100}], {lastDay: 30, today: null, carriedLimit: null});
    assert.deepEqual(rows.map(row => [row.day, row.kind]), [[30, 'missing'], [29, 'missing'], [28, 'sample']]);
});

test('previousLimit skips months without a limit and crosses the year', () => {
    const history = {version: 1, providers: {codex: {
        '2026-11': {'3': sample(5, 900)},
        '2026-12': {'2': sample(5, null)},
        '2027-01': {'1': sample(1, 1000)},
    }}};
    assert.equal(previousLimit(history, 'codex', '2027-01'), 900);
    assert.deepEqual(historyMonths(history, 'codex', new Date(2027, 0, 5)), ['2026-11', '2026-12', '2027-01']);
});

test('historySummary without any limit', () => {
    const rows = historyRows([{day: 2, used: 4, limit: null}], {lastDay: 2, today: 2, carriedLimit: null});
    assert.equal(historySummary(rows).limit, null);
});
