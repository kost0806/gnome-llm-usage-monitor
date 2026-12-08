import {test} from 'node:test';
import assert from 'node:assert/strict';

import {
    amountText,
    axisLabelLeft,
    axisLabels,
    exhaustionDay,
    forecastTexts,
    limitChanges,
    limitChangesText,
    limitForecast,
    niceCeil,
    plotX,
    projectedUsage,
    trendChartModel,
    trendSamples,
} from '../ai-usage@local/lib/forecast.js';
import {monthCycle} from '../ai-usage@local/lib/pace.js';

// Day 10 of a 31-day month.
const DEC_10 = monthCycle(new Date(2026, 11, 10, 15));

function sample(day, used, limit) {
    return {day, used, limit};
}

test('projectedUsage extends the month-to-date daily average to the month', () => {
    assert.equal(projectedUsage(100, DEC_10), 310);
    assert.equal(projectedUsage(0, DEC_10), 0);
    assert.equal(projectedUsage(null, DEC_10), null);
    assert.equal(projectedUsage(10, {elapsedDays: 0, totalDays: 31}), null);
});

test('exhaustionDay is the day usage reaches the limit at the current pace', () => {
    assert.equal(exhaustionDay(100, 250, DEC_10), 25);
    assert.equal(exhaustionDay(100, 255, DEC_10), 26);
    assert.equal(exhaustionDay(100, 310, DEC_10), 31);
});

test('exhaustionDay: 0 once reached, null when the limit lasts or is unknown', () => {
    assert.equal(exhaustionDay(250, 250, DEC_10), 0);
    assert.equal(exhaustionDay(300, 250, DEC_10), 0);
    assert.equal(exhaustionDay(100, 311, DEC_10), null);
    assert.equal(exhaustionDay(0, 100, DEC_10), null);
    assert.equal(exhaustionDay(100, null, DEC_10), null);
    assert.equal(exhaustionDay(100, 0, DEC_10), null);
});

test('exhaustionDay is not pushed a day late by floating-point error', () => {
    // 111 * 3 / 33.3 is 10.000000000000002 in floating point.
    assert.equal(exhaustionDay(33.3, 111, {elapsedDays: 3, totalDays: 30}), 10);
});

test('limitForecast rounds the required limit up and reports the shortfall', () => {
    assert.deepEqual(limitForecast({used: 100.1, limit: 300}, DEC_10), {
        projected: 310.31,
        required: 311,
        limit: 300,
        shortfall: 11,
        exhaustionDay: 30,
    });
    const roomy = limitForecast({used: 100, limit: 500}, DEC_10);
    assert.equal(roomy.required, 310);
    assert.equal(roomy.shortfall, -190);
    assert.equal(roomy.exhaustionDay, null);
});

test('limitForecast without a usable limit or usage', () => {
    const noLimit = limitForecast({used: 100, limit: 0}, DEC_10);
    assert.equal(noLimit.limit, null);
    assert.equal(noLimit.shortfall, null);
    assert.equal(limitForecast({used: null, limit: 300}, DEC_10), null);
});

test('trendSamples puts live usage in as today and ignores later days', () => {
    const samples = [sample(1, 5, 200), sample(9, 80, 200), sample(10, 90, 200), sample(12, 1, 1)];
    assert.deepEqual(trendSamples(samples, {used: 95, limit: 250, resetsAt: null}, DEC_10), [
        sample(1, 5, 200), sample(9, 80, 200), sample(10, 95, 250),
    ]);
});

test('trendSamples drops samples left over from the previous month', () => {
    // Day 1 was fetched before the provider reset: last month's total.
    const samples = [sample(1, 412, 500), sample(2, 9, 300), sample(3, 20, 300)];
    const cycle = monthCycle(new Date(2026, 11, 4));
    assert.deepEqual(trendSamples(samples, {used: 31, limit: 300}, cycle), [
        sample(2, 9, 300), sample(3, 20, 300), sample(4, 31, 300),
    ]);
});

test('limitChanges counts changes over the known limits', () => {
    assert.deepEqual(limitChanges([
        sample(1, 0, 200), sample(2, 1, null), sample(3, 2, 250), sample(4, 3, 250), sample(5, 4, 300),
    ]), {first: 200, last: 300, changes: 2});
    assert.equal(limitChanges([sample(1, 0, 200), sample(2, 1, 200)]), null);
    assert.equal(limitChanges([sample(1, 0, null)]), null);
    assert.equal(limitChanges([]), null);
});

test('niceCeil rounds up to a readable axis maximum', () => {
    assert.equal(niceCeil(456), 500);
    assert.equal(niceCeil(500), 500);
    assert.equal(niceCeil(501), 600);
    assert.equal(niceCeil(6169), 7000);
    assert.equal(niceCeil(7001), 8000);
    assert.equal(niceCeil(105), 120);
    assert.equal(niceCeil(0.31), 0.4);
    assert.equal(niceCeil(0), 1);
});

test('trendChartModel: usage from (0, 0), limit as steps, projection to the month end', () => {
    const samples = [sample(2, 20, 200), sample(5, 50, 200), sample(7, 70, 250), sample(10, 100, 300)];
    const forecast = limitForecast({used: 100, limit: 300}, DEC_10);
    const model = trendChartModel(samples, forecast, DEC_10);

    assert.equal(model.totalDays, 31);
    assert.deepEqual(model.usage, [
        {x: 0, y: 0}, {x: 2, y: 20}, {x: 5, y: 50}, {x: 7, y: 70}, {x: 10, y: 100},
    ]);
    assert.deepEqual(model.limit, [
        {x: 1, y: 200}, {x: 2, y: 200}, {x: 5, y: 200},
        {x: 6, y: 200}, {x: 6, y: 250}, {x: 7, y: 250},
        {x: 9, y: 250}, {x: 9, y: 300}, {x: 10, y: 300},
    ]);
    assert.deepEqual(model.limitAhead, [{x: 10, y: 300}, {x: 31, y: 300}]);
    assert.deepEqual(model.projection, [{x: 10, y: 100}, {x: 31, y: 310}]);
    assert.deepEqual(model.exhaustion, {x: 30, y: 300});
    assert.equal(model.yMax, 400); // 310 × 1.05 → 400
});

test('trendChartModel without a limit or on the last day', () => {
    const lastDay = monthCycle(new Date(2026, 11, 31));
    const forecast = limitForecast({used: 50, limit: null}, lastDay);
    const model = trendChartModel([sample(31, 50, null)], forecast, lastDay);
    assert.deepEqual(model.limit, []);
    assert.equal(model.limitAhead, null);
    assert.equal(model.projection, null);
    assert.equal(model.exhaustion, null);
    assert.equal(model.yMax, 60);
});

test('trendChartModel marks no exhaustion once the limit is reached', () => {
    const forecast = limitForecast({used: 320, limit: 300}, DEC_10);
    const model = trendChartModel([sample(10, 320, 300)], forecast, DEC_10);
    assert.equal(model.exhaustion, null);
});

test('amountText: dollars with cents only when needed, whole credits', () => {
    assert.equal(amountText('claude', 413), '$413');
    assert.equal(amountText('claude', 112.5), '$112.50');
    assert.equal(amountText('claude', 299.999), '$300');
    assert.equal(amountText('codex', 6200.4), '6200');
    assert.equal(amountText('claude', null), '—');
});

test('forecastTexts when the limit has to go up', () => {
    const forecast = limitForecast({used: 140.2, limit: 300}, DEC_10);
    assert.deepEqual(forecastTexts('claude', forecast, DEC_10), {
        required: '$435',
        limit: '현재 한도 $300',
        gap: '$135 증액 필요',
        isShort: true,
        exhaustion: '12월 22일 현재 한도 소진 예상',
    });
});

test('forecastTexts with room to spare, for Codex credits', () => {
    const forecast = limitForecast({used: 1000, limit: 5875}, DEC_10);
    assert.deepEqual(forecastTexts('codex', forecast, DEC_10), {
        required: '3100 크레딧',
        limit: '현재 한도 5875',
        gap: '2775 여유',
        isShort: false,
        exhaustion: '월말까지 현재 한도로 충분',
    });
});

test('forecastTexts once the limit is reached, and without a limit', () => {
    const reached = forecastTexts('claude', limitForecast({used: 300, limit: 300}, DEC_10), DEC_10);
    assert.equal(reached.exhaustion, '현재 한도 도달');
    assert.equal(reached.gap, '$630 증액 필요');

    const unknown = forecastTexts('claude', limitForecast({used: 10, limit: null}, DEC_10), DEC_10);
    assert.equal(unknown.limit, '현재 한도 —');
    assert.equal(unknown.gap, '');
    assert.equal(unknown.isShort, false);
    assert.equal(unknown.exhaustion, '');
});

test('limitChangesText', () => {
    assert.equal(limitChangesText('claude', {first: 200, last: 300, changes: 2}), '이번 달 한도 $200 → $300 · 변경 2회');
    assert.equal(limitChangesText('codex', {first: 5000, last: 5875, changes: 1}), '이번 달 한도 5000 → 5875 · 변경 1회');
});

test('plotX maps days onto the plot between the insets', () => {
    assert.equal(plotX(0, 31, 300, 6), 6);
    assert.equal(plotX(31, 31, 300, 6), 294);
    assert.equal(plotX(15.5, 31, 300, 6), 150);
});

const kinds = labels => labels.map(({kind, text}) => `${kind}:${text}`);

test('axisLabels puts today and the exhaustion day under their dots, between the month ends', () => {
    const labels = axisLabels({totalDays: 31, today: 10, exhaustion: {x: 25.4, day: 26}}, 3);
    assert.deepEqual(kinds(labels), ['today:10일', 'exhaustion:26일', 'start:1일', 'end:31일']);
    assert.deepEqual(labels.map(({anchor, x}) => [anchor, x]),
        [['center', 10], ['center', 25.4], ['start', 0], ['end', 31]]);
});

test('axisLabels drops a label too close to one that matters more', () => {
    // Today near the start hides "1일"; the exhaustion day near the end hides "31일".
    assert.deepEqual(kinds(axisLabels({totalDays: 31, today: 2, exhaustion: {x: 30.2, day: 31}}, 3)),
        ['today:2일', 'exhaustion:31일']);
    // The exhaustion day next to today gives way to today.
    assert.deepEqual(kinds(axisLabels({totalDays: 31, today: 10, exhaustion: {x: 11.5, day: 12}}, 3)),
        ['today:10일', 'start:1일', 'end:31일']);
});

test('axisLabels without an exhaustion dot', () => {
    assert.deepEqual(kinds(axisLabels({totalDays: 30, today: 15, exhaustion: null}, 3)),
        ['today:15일', 'start:1일', 'end:30일']);
    assert.deepEqual(kinds(axisLabels({totalDays: 30, today: 30, exhaustion: null}, 3)),
        ['today:30일', 'start:1일']);
});

test('axisLabelLeft centers a dot label on its dot but keeps it inside the row', () => {
    assert.equal(axisLabelLeft('center', 100, 20, 300), 90);
    assert.equal(axisLabelLeft('center', 4, 20, 300), 0);
    assert.equal(axisLabelLeft('center', 296, 20, 300), 280);
    assert.equal(axisLabelLeft('start', 6, 20, 300), 0);
    assert.equal(axisLabelLeft('end', 294, 20, 300), 280);
});
