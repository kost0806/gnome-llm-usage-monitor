import {test} from 'node:test';
import assert from 'node:assert/strict';

import {
    percentOf,
    severityOf,
    severityColor,
    fillColor,
    fillWidthPx,
    hexToRgb,
    menuAmountText,
    percentText,
    resetText,
    clockText,
    footerText,
    DisplayMode,
    normalizeDisplayMode,
    gauge,
    shownExpected,
    percentLabel,
    capsuleText,
} from '../ai-usage@local/lib/format.js';

test('percentOf rounds used/limit*100', () => {
    assert.equal(percentOf({used: 23.4, limit: 233}), 10);
    assert.equal(percentOf({used: 121, limit: 5875}), 2);
    assert.equal(percentOf({used: 5640, limit: 5875}), 96);
});

test('percentOf returns null when limit is 0 or missing', () => {
    assert.equal(percentOf({used: 5, limit: 0}), null);
    assert.equal(percentOf({used: 5, limit: null}), null);
    assert.equal(percentOf({used: 5}), null);
});

test('severityOf uses 75 / 95 thresholds', () => {
    assert.equal(severityOf(null), 'normal');
    assert.equal(severityOf(0), 'normal');
    assert.equal(severityOf(74), 'normal');
    assert.equal(severityOf(75), 'warning');
    assert.equal(severityOf(94), 'warning');
    assert.equal(severityOf(95), 'critical');
    assert.equal(severityOf(120), 'critical');
});

test('severityColor maps to design colors, null for normal', () => {
    assert.equal(severityColor('normal'), null);
    assert.equal(severityColor('warning'), '#f5c26b');
    assert.equal(severityColor('critical'), '#ff8a7a');
});

test('fillColor is white for normal and the severity color otherwise', () => {
    assert.equal(fillColor(10), '#ffffff');
    assert.equal(fillColor(null), '#ffffff');
    assert.equal(fillColor(80), '#f5c26b');
    assert.equal(fillColor(96), '#ff8a7a');
});

test('fillWidthPx scales percent to the track width', () => {
    assert.equal(fillWidthPx(10, 60), 6);
    assert.equal(fillWidthPx(2, 60), 1);
    assert.equal(fillWidthPx(96, 60), 58);
    assert.equal(fillWidthPx(50, 300), 150);
});

test('fillWidthPx clamps to the track and treats null as empty', () => {
    assert.equal(fillWidthPx(null, 60), 0);
    assert.equal(fillWidthPx(-5, 60), 0);
    assert.equal(fillWidthPx(140, 60), 60);
});

test('hexToRgb converts #rrggbb to 0–1 components for cairo', () => {
    assert.deepEqual(hexToRgb('#ffffff'), [1, 1, 1]);
    assert.deepEqual(hexToRgb('#000000'), [0, 0, 0]);
    assert.deepEqual(hexToRgb('#ff8a7a'), [1, 0x8a / 255, 0x7a / 255]);
});

test('menuAmountText uses two decimals for Claude and credits label for Codex', () => {
    assert.equal(menuAmountText('claude', {used: 23.4, limit: 233}), '$23.40 / $233.00');
    assert.equal(menuAmountText('codex', {used: 121, limit: 5875}), '121 / 5875 크레딧');
    assert.equal(menuAmountText('codex', {used: 121, limit: null}), '121 / — 크레딧');
});

test('percentText', () => {
    assert.equal(percentText({used: 23.4, limit: 233}), '10%');
    assert.equal(percentText({used: 6100, limit: 5875}), '104%');
    assert.equal(percentText({used: 1, limit: 0}), '—');
});

test('resetText renders Korean month/day, null without date', () => {
    assert.equal(resetText(new Date(2026, 10, 1)), '초기화 11월 1일');
    assert.equal(resetText(new Date(2026, 9, 8, 23, 59)), '초기화 10월 8일');
    assert.equal(resetText(null), null);
    assert.equal(resetText(undefined), null);
});

test('clockText pads hours and minutes', () => {
    assert.equal(clockText(new Date(2026, 9, 1, 14, 30)), '14:30');
    assert.equal(clockText(new Date(2026, 9, 1, 9, 5)), '09:05');
});

test('footerText shows last and next refresh', () => {
    const last = new Date(2026, 9, 1, 14, 30);
    const next = new Date(2026, 9, 1, 14, 35);
    assert.equal(footerText(last, next), '마지막 갱신 14:30 · 다음 14:35');
    assert.equal(footerText(null, next), '마지막 갱신 — · 다음 14:35');
});

test('normalizeDisplayMode keeps known modes and falls back to usage', () => {
    assert.equal(normalizeDisplayMode('usage'), DisplayMode.USAGE);
    assert.equal(normalizeDisplayMode('remaining'), DisplayMode.REMAINING);
    assert.equal(normalizeDisplayMode(''), DisplayMode.USAGE);
    assert.equal(normalizeDisplayMode(null), DisplayMode.USAGE);
});

test('gauge fills by usage, or by what is left, coloured by usage either way', () => {
    assert.deepEqual(gauge({used: 23.4, limit: 233}, DisplayMode.USAGE), {percent: 10, color: '#ffffff'});
    assert.deepEqual(gauge({used: 23.4, limit: 233}, DisplayMode.REMAINING), {percent: 90, color: '#ffffff'});
    assert.deepEqual(gauge({used: 5640, limit: 5875}, DisplayMode.REMAINING), {percent: 4, color: '#ff8a7a'});
    assert.deepEqual(gauge({used: 6100, limit: 5875}, DisplayMode.REMAINING), {percent: -4, color: '#ff8a7a'});
});

test('gauge is empty without a usable limit', () => {
    assert.deepEqual(gauge({used: 5, limit: null}, DisplayMode.USAGE), {percent: null, color: '#ffffff'});
    assert.deepEqual(gauge({used: 5, limit: 0}, DisplayMode.REMAINING), {percent: null, color: '#ffffff'});
});

test('shownExpected turns the expected usage into the expected share left', () => {
    assert.equal(shownExpected(45, DisplayMode.USAGE), 45);
    assert.equal(shownExpected(45, DisplayMode.REMAINING), 55);
});

test('percentLabel', () => {
    assert.equal(percentLabel(10), '10%');
    assert.equal(percentLabel(-4), '-4%');
    assert.equal(percentLabel(null), '—');
});

test('capsuleText shows the usage percent in usage mode', () => {
    assert.equal(capsuleText('claude', {used: 23.4, limit: 233}, DisplayMode.USAGE), '10%');
    assert.equal(capsuleText('codex', {used: 121, limit: 0}, DisplayMode.USAGE), '—');
});

test('capsuleText shows what is left, rounded down, in remaining mode', () => {
    assert.equal(capsuleText('claude', {used: 23.4, limit: 233}, DisplayMode.REMAINING), '$209');
    assert.equal(capsuleText('codex', {used: 121, limit: 5875}, DisplayMode.REMAINING), '5754');
    assert.equal(capsuleText('codex', {used: 0, limit: 9999}, DisplayMode.REMAINING), '9999');
    assert.equal(capsuleText('claude', {used: 6100, limit: 5875}, DisplayMode.REMAINING), '-$225');
    assert.equal(capsuleText('codex', {used: 5, limit: null}, DisplayMode.REMAINING), '—');
});

test('capsuleText shortens 10000 and up to thousands so it fits the capsule', () => {
    assert.equal(capsuleText('codex', {used: 0, limit: 10000}, DisplayMode.REMAINING), '10k');
    assert.equal(capsuleText('codex', {used: 0, limit: 12399}, DisplayMode.REMAINING), '12.3k');
    assert.equal(capsuleText('claude', {used: 1, limit: 150000}, DisplayMode.REMAINING), '$149k');
});

test('menuAmountText shows what is left of the limit in remaining mode', () => {
    assert.equal(menuAmountText('claude', {used: 23.4, limit: 233}, DisplayMode.REMAINING), '$209.60 / $233.00 남음');
    assert.equal(menuAmountText('codex', {used: 121, limit: 5875}, DisplayMode.REMAINING), '5754 / 5875 크레딧 남음');
    assert.equal(menuAmountText('claude', {used: 240.5, limit: 233}, DisplayMode.REMAINING), '-$7.50 / $233.00 남음');
    assert.equal(menuAmountText('codex', {used: 121, limit: null}, DisplayMode.REMAINING), '— / — 크레딧 남음');
});

test('menuAmountText defaults to usage mode', () => {
    assert.equal(menuAmountText('claude', {used: 23.4, limit: 233}, DisplayMode.USAGE), '$23.40 / $233.00');
});
