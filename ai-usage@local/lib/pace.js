// Billing-cycle pace (design 04): expected usage so far, gap, daily average.
// Pure functions: no gi:// imports, so they can be unit-tested with plain node.
//
// Both providers reset on the 1st of each month, so the cycle is the calendar
// month and one expected value covers both.

import {amountText} from './forecast.js';

const NONE = '—';

// Calendar month containing `now`. Today counts as elapsed.
export function monthCycle(now) {
    const year = now.getFullYear();
    const month = now.getMonth();
    return {
        elapsedDays: now.getDate(),
        totalDays: new Date(year, month + 1, 0).getDate(),
        startsAt: new Date(year, month, 1),
        endsAt: new Date(year, month + 1, 1),
    };
}

// Share of the cycle elapsed, i.e. where usage would be if spread evenly.
export function expectedPercent(cycle) {
    return Math.round(cycle.elapsedDays / cycle.totalDays * 100);
}

// {expected: '기댓값 45%', gap: '3%p 여유' | '5%p 초과', isOver}
export function paceText(percent, expected) {
    const gap = percent - expected;
    const isOver = gap > 0;
    return {
        expected: `기댓값 ${expected}%`,
        gap: isOver ? `${gap}%p 초과` : `${-gap}%p 여유`,
        isOver,
    };
}

// Remaining display mode (format.js DisplayMode): the same row in the
// provider's own unit. expected: what should be left by now if the limit
// were used evenly over the month; gap: how far what is left is above it
// (여유) or below it (초과). → {expected: '기댓값 $180.39', gap: '$29.21 여유', isOver},
// or null without a usable limit.
export function remainingPaceText(provider, usage, cycle) {
    const {used, limit} = usage;
    if (typeof used !== 'number' || typeof limit !== 'number' || limit <= 0 || cycle.totalDays <= 0)
        return null;
    const expectedUsed = limit * cycle.elapsedDays / cycle.totalDays;
    const gap = used - expectedUsed;
    const gapText = amountText(provider, Math.abs(gap));
    // An overage that rounds to "$0" / "0" is not flagged.
    const isOver = gap > 0 && gapText !== amountText(provider, 0);
    return {
        expected: `기댓값 ${amountText(provider, limit - expectedUsed)}`,
        gap: `${gapText} ${isOver ? '초과' : '여유'}`,
        isOver,
    };
}

// Claude: "일평균 $7.01", Codex: "일평균 210" (whole credits).
export function dailyAverageText(provider, used, elapsedDays) {
    if (typeof used !== 'number' || elapsedDays <= 0)
        return `일평균 ${NONE}`;
    const perDay = used / elapsedDays;
    return provider === 'claude'
        ? `일평균 $${perDay.toFixed(2)}`
        : `일평균 ${Math.round(perDay)}`;
}

// "14/31일"
export function cycleDaysText(cycle) {
    return `${cycle.elapsedDays}/${cycle.totalDays}일`;
}
