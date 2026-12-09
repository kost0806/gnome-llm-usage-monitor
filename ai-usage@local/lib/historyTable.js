// The usage/limit history dialog's model: one row per day of a month, newest
// first, with each day's usage and every limit change (lib/historyDialog.js
// draws it). Pure functions: no gi:// imports, so they can be unit-tested
// with plain node.
//
// History keeps one sample per day (the last value fetched that day), so a
// limit changed twice in one day shows as one change, and a day the extension
// did not run is a gap: the next recorded day's usage covers the gap too.

import {amountText, dropStale, trendSamples} from './forecast.js';
import {cycleKey, cycleSamples} from './history.js';
import {monthCycle} from './pace.js';

const NONE = '—';

function isAmount(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function parseKey(key) {
    const [year, month] = key.split('-').map(Number);
    return {year, month};
}

// Months with records for `provider`, plus this one, oldest first. Months
// after this one (a clock that was once wrong) are left out.
export function historyMonths(history, provider, now) {
    const current = cycleKey(now);
    const recorded = Object.keys(history.providers[provider] ?? {}).filter(key => key <= current);
    return [...new Set([...recorded, current])].sort();
}

// '2026-12' → '2026년 12월'
export function monthTitle(key) {
    const {year, month} = parseKey(key);
    return `${year}년 ${month}월`;
}

// Number of days in month `key`.
export function monthLength(key) {
    const {year, month} = parseKey(key);
    return new Date(year, month, 0).getDate();
}

// → [{day, used, limit}] for `provider` in month `key`, stale samples dropped.
// This month: today is the live `usage` when there is one (as the trend
// chart shows it), and days after today are ignored.
export function monthSamples(history, provider, key, now, usage) {
    const samples = cycleSamples(history, provider, key);
    if (key !== cycleKey(now))
        return dropStale(samples);
    const cycle = monthCycle(now);
    if (usage && isAmount(usage.used))
        return trendSamples(samples, usage, cycle);
    return dropStale(samples.filter(sample => sample.day <= cycle.elapsedDays));
}

// Last limit recorded in a month before `key`, to tell whether the month's
// first record changed it. null: none recorded.
export function previousLimit(history, provider, key) {
    const earlier = Object.keys(history.providers[provider] ?? {})
        .filter(other => other < key)
        .sort()
        .reverse();
    for (const other of earlier) {
        const limits = cycleSamples(history, provider, other).map(sample => sample.limit).filter(isAmount);
        if (limits.length > 0)
            return limits.at(-1);
    }
    return null;
}

function sampleRow(sample, previous, lastLimit, today) {
    const daily = sample.used - (previous?.used ?? 0);
    const hasChange = isAmount(sample.limit) && lastLimit !== null && sample.limit !== lastLimit;
    return {
        day: sample.day,
        kind: 'sample',
        used: sample.used,
        daily,
        // Usage since the previous record (or the 1st), so a gap's days are in it.
        span: sample.day - (previous?.day ?? 0),
        limit: sample.limit,
        percent: isAmount(sample.limit) && sample.limit > 0 ? sample.used / sample.limit * 100 : null,
        change: hasChange ? sample.limit - lastLimit : null,
        isToday: sample.day === today,
    };
}

// samples: monthSamples(). lastDay: last day the table covers (today, or the
// month's last day). today: today's day in this month, null for other months.
// carriedLimit: previousLimit(). → rows from the first recorded day to lastDay,
// newest first: {day, kind: 'sample', used, daily, span, limit, percent,
// change, isToday} or {day, kind: 'missing'}.
export function historyRows(samples, {lastDay, today, carriedLimit}) {
    if (samples.length === 0)
        return [];
    const byDay = new Map(samples.map(sample => [sample.day, sample]));
    const rows = [];
    let previous = null;
    let lastLimit = isAmount(carriedLimit) ? carriedLimit : null;
    for (let day = samples[0].day; day <= Math.max(lastDay, samples.at(-1).day); day++) {
        const sample = byDay.get(day);
        if (!sample) {
            rows.push({day, kind: 'missing'});
            continue;
        }
        rows.push(sampleRow(sample, previous, lastLimit, today));
        previous = sample;
        if (isAmount(sample.limit))
            lastLimit = sample.limit;
    }
    return rows.reverse();
}

function changeTotals(changes) {
    return {count: changes.length, total: changes.reduce((sum, change) => sum + Math.abs(change), 0)};
}

// rows: historyRows(). → {used, dailyAverage, limit, increase, decrease} as of
// the latest record, increase/decrease: {count, total}. null without records.
export function historySummary(rows) {
    const recorded = rows.filter(row => row.kind === 'sample');
    if (recorded.length === 0)
        return null;
    const latest = recorded[0];
    const changes = recorded.map(row => row.change).filter(change => change !== null);
    const limits = recorded.map(row => row.limit).filter(isAmount);
    return {
        used: latest.used,
        dailyAverage: latest.used / latest.day,
        limit: limits.length > 0 ? limits[0] : null,
        increase: changeTotals(changes.filter(change => change > 0)),
        decrease: changeTotals(changes.filter(change => change < 0)),
    };
}

// '+$100' / '-$25.50' / '+500'
export function changeText(provider, change) {
    const sign = change > 0 ? '+' : change < 0 ? '-' : '';
    return `${sign}${amountText(provider, Math.abs(change))}`;
}

// One table row's cell texts. month: 1-12.
export function rowTexts(provider, month, row) {
    const date = `${month}월 ${row.day}일`;
    if (row.kind === 'missing')
        return {date, note: '기록 없음'};
    const hasChange = row.change !== null;
    return {
        date: row.isToday ? `${date} (오늘)` : date,
        used: amountText(provider, row.used),
        daily: amountText(provider, row.daily),
        span: row.span > 1 ? `${row.span}일분` : '',
        limit: amountText(provider, row.limit),
        percent: row.percent === null ? NONE : `${Math.round(row.percent)}%`,
        change: hasChange ? `${row.change > 0 ? '증액' : '감액'} ${changeText(provider, row.change)}` : '',
        isIncrease: hasChange && row.change > 0,
    };
}

// The summary cards' values: {used, dailyAverage, limit, changes}.
export function summaryTexts(provider, summary) {
    const {increase, decrease} = summary;
    const parts = [];
    if (increase.count > 0)
        parts.push(`+${amountText(provider, increase.total)} · ${increase.count}회`);
    if (decrease.count > 0)
        parts.push(`감액 ${decrease.count}회`);
    return {
        used: amountText(provider, summary.used),
        dailyAverage: amountText(provider, summary.dailyAverage),
        limit: amountText(provider, summary.limit),
        changes: parts.length > 0 ? parts.join(' · ') : '없음',
    };
}

// '기록 9일 / 10일': days with a record among the days the table covers.
export function recordedDaysText(rows) {
    const recorded = rows.filter(row => row.kind === 'sample').length;
    return `기록 ${recorded}일 / ${rows.length}일`;
}
