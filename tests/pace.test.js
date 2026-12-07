import {test} from 'node:test';
import assert from 'node:assert/strict';

import {
    monthCycle,
    expectedPercent,
    paceText,
    remainingPaceText,
    dailyAverageText,
    cycleDaysText,
} from '../ai-usage@local/lib/pace.js';

test('monthCycle counts today as elapsed and ends on the next 1st', () => {
    const cycle = monthCycle(new Date(2026, 9, 14, 14, 32));
    assert.equal(cycle.elapsedDays, 14);
    assert.equal(cycle.totalDays, 31);
    assert.deepEqual(cycle.startsAt, new Date(2026, 9, 1));
    assert.deepEqual(cycle.endsAt, new Date(2026, 10, 1));
});

test('monthCycle handles short months and year end', () => {
    assert.equal(monthCycle(new Date(2026, 1, 1)).totalDays, 28);
    assert.equal(monthCycle(new Date(2028, 1, 29)).totalDays, 29);
    assert.deepEqual(monthCycle(new Date(2026, 11, 31)).endsAt, new Date(2027, 0, 1));
});

test('expectedPercent rounds elapsed/total', () => {
    assert.equal(expectedPercent({elapsedDays: 14, totalDays: 31}), 45);
    assert.equal(expectedPercent({elapsedDays: 1, totalDays: 30}), 3);
    assert.equal(expectedPercent({elapsedDays: 31, totalDays: 31}), 100);
});

test('paceText reports headroom when at or under expected', () => {
    assert.deepEqual(paceText(42, 45), {expected: '기댓값 45%', gap: '3%p 여유', isOver: false});
    assert.deepEqual(paceText(45, 45), {expected: '기댓값 45%', gap: '0%p 여유', isOver: false});
});

test('paceText reports overage when above expected', () => {
    assert.deepEqual(paceText(50, 45), {expected: '기댓값 45%', gap: '5%p 초과', isOver: true});
});

const DEC_7 = {elapsedDays: 7, totalDays: 31};

test('remainingPaceText shows what should be left, and the gap, in dollars for Claude', () => {
    // Expected use so far: 233 × 7/31 = 52.61 → 180.39 should be left.
    assert.deepEqual(remainingPaceText('claude', {used: 23.4, limit: 233}, DEC_7),
        {expected: '기댓값 $180.39', gap: '$29.21 여유', isOver: false});
    assert.deepEqual(remainingPaceText('claude', {used: 100, limit: 233}, DEC_7),
        {expected: '기댓값 $180.39', gap: '$47.39 초과', isOver: true});
});

test('remainingPaceText uses whole credits for Codex', () => {
    // Expected use so far: 5875 × 7/31 = 1326.61 → 4548.39 should be left.
    assert.deepEqual(remainingPaceText('codex', {used: 121, limit: 5875}, DEC_7),
        {expected: '기댓값 4548', gap: '1206 여유', isOver: false});
});

test('remainingPaceText does not flag an overage that rounds to nothing', () => {
    // Expected use on day 1 of 31: 3100 / 31 = 100.
    assert.deepEqual(remainingPaceText('codex', {used: 100.3, limit: 3100}, {elapsedDays: 1, totalDays: 31}),
        {expected: '기댓값 3000', gap: '0 여유', isOver: false});
});

test('remainingPaceText is null without a usable limit', () => {
    assert.equal(remainingPaceText('claude', {used: 5, limit: null}, DEC_7), null);
    assert.equal(remainingPaceText('codex', {used: 5, limit: 0}, DEC_7), null);
});

test('dailyAverageText formats dollars for Claude and whole credits for Codex', () => {
    assert.equal(dailyAverageText('claude', 98.2, 14), '일평균 $7.01');
    assert.equal(dailyAverageText('codex', 2940, 14), '일평균 210');
    assert.equal(dailyAverageText('codex', 100, 3), '일평균 33');
});

test('dailyAverageText falls back to a dash without usable input', () => {
    assert.equal(dailyAverageText('claude', null, 14), '일평균 —');
    assert.equal(dailyAverageText('codex', 10, 0), '일평균 —');
});

test('cycleDaysText shows elapsed/total days', () => {
    assert.equal(cycleDaysText({elapsedDays: 14, totalDays: 31}), '14/31일');
});
