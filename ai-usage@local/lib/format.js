// Display strings, percentages and severity. Pure functions: no gi:// imports,
// so they can be unit-tested with plain node (see tests/format.test.js).

const WARNING_PERCENT = 75;
const COMPACT_FROM = 10000;
const CRITICAL_PERCENT = 95;
const NONE = '—';

const NORMAL_FILL = '#ffffff';

const SEVERITY_COLORS = Object.freeze({
    normal: null,
    warning: '#f5c26b',
    critical: '#ff8a7a',
});

function hasLimit(usage) {
    return typeof usage.limit === 'number' && usage.limit > 0;
}

export function percentOf(usage) {
    return hasLimit(usage) ? Math.round(usage.used / usage.limit * 100) : null;
}

export function severityOf(percent) {
    if (percent === null)
        return 'normal';
    if (percent >= CRITICAL_PERCENT)
        return 'critical';
    if (percent >= WARNING_PERCENT)
        return 'warning';
    return 'normal';
}

export function severityColor(severity) {
    return SEVERITY_COLORS[severity] ?? null;
}

// Bar/capsule fill: severity color, plain white while normal.
export function fillColor(percent) {
    return severityColor(severityOf(percent)) ?? NORMAL_FILL;
}

// Filled width in px; overuse (>100%) fills the track, unknown is empty.
export function fillWidthPx(percent, trackWidth) {
    const clamped = Math.max(0, Math.min(100, percent ?? 0));
    return Math.round(trackWidth * clamped / 100);
}

// "#rrggbb" → [r, g, b] in 0–1, as cairo's setSourceRGB(A) takes them.
export function hexToRgb(hex) {
    const value = parseInt(hex.slice(1), 16);
    return [16, 8, 0].map(shift => ((value >> shift) & 0xff) / 255);
}

function wholeUnits(value, suffix) {
    return typeof value === 'number' ? `${Math.floor(value)}${suffix}` : NONE;
}

function dollars(value) {
    if (typeof value !== 'number')
        return NONE;
    return `${value < 0 ? '-' : ''}$${Math.abs(value).toFixed(2)}`;
}

// How the panel capsules and the provider blocks show usage: the share used
// so far, or what is left of the limit. GSettings key `display-mode`.
export const DisplayMode = Object.freeze({USAGE: 'usage', REMAINING: 'remaining'});

export function normalizeDisplayMode(value) {
    return value === DisplayMode.REMAINING ? DisplayMode.REMAINING : DisplayMode.USAGE;
}

function isRemaining(mode) {
    return mode === DisplayMode.REMAINING;
}

// Limit minus used; negative once over the limit. null without a usable limit.
function remainingOf(usage) {
    return hasLimit(usage) && typeof usage.used === 'number' ? usage.limit - usage.used : null;
}

// Claude: "$23.40 / $233.00", Codex: "121 / 5875 크레딧".
// Remaining mode: "$209.60 / $233.00 남음", "5754 / 5875 크레딧 남음".
export function menuAmountText(provider, usage, mode = DisplayMode.USAGE) {
    const shown = isRemaining(mode) ? remainingOf(usage) : usage.used;
    const suffix = isRemaining(mode) ? ' 남음' : '';
    if (provider === 'claude')
        return `${dollars(shown)} / ${dollars(usage.limit)}${suffix}`;
    return `${wholeUnits(shown, '')} / ${wholeUnits(usage.limit, '')} 크레딧${suffix}`;
}

// Panel capsule and menu: "10%", or "—" without a usable limit.
export function percentText(usage) {
    return percentLabel(percentOf(usage));
}

export function percentLabel(percent) {
    return percent === null ? NONE : `${percent}%`;
}

// Bar / capsule fill: {percent, color}. percent is the share used, or the
// share left (100 - used, below 0 once over the limit) in remaining mode;
// null without a usable limit. The color always follows usage severity, so
// an almost empty "left" gauge turns red.
export function gauge(usage, mode) {
    const used = percentOf(usage);
    const percent = used !== null && isRemaining(mode) ? 100 - used : used;
    return {percent, color: fillColor(used)};
}

// Expected-pace percent in the terms gauge() fills by.
export function shownExpected(expected, mode) {
    return isRemaining(mode) ? 100 - expected : expected;
}

// Whole number for the 60px capsule: "9999", "12.3k", "149k". Rounded down.
function compactWhole(value) {
    if (value < COMPACT_FROM)
        return String(value);
    // Floor whole hundreds first, so float error never drops a tenth.
    const tenths = Math.floor(value / 100);
    return tenths < 1000 ? `${tenths / 10}k` : `${Math.floor(tenths / 10)}k`;
}

// Panel capsule: "10%" in usage mode. Remaining mode: what is left, rounded
// down so it never shows more than there is: "$209", "5754", "-$225".
// "—" without a usable limit.
export function capsuleText(provider, usage, mode) {
    if (!isRemaining(mode))
        return percentText(usage);
    const remaining = remainingOf(usage);
    if (remaining === null)
        return NONE;
    const whole = Math.floor(remaining);
    const sign = whole < 0 ? '-' : '';
    const unit = provider === 'claude' ? '$' : '';
    return `${sign}${unit}${compactWhole(Math.abs(whole))}`;
}

export function resetText(date) {
    if (!(date instanceof Date))
        return null;
    return `초기화 ${date.getMonth() + 1}월 ${date.getDate()}일`;
}

export function clockText(date) {
    const pad = n => String(n).padStart(2, '0');
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function footerText(lastRefreshAt, nextRefreshAt) {
    const last = lastRefreshAt ? clockText(lastRefreshAt) : NONE;
    const next = nextRefreshAt ? clockText(nextRefreshAt) : NONE;
    return `마지막 갱신 ${last} · 다음 ${next}`;
}
