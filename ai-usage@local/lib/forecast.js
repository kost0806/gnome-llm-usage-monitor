// Limit trend for one provider (the menu's "한도 추이" block): month-end usage
// projected at the month-to-date daily average, the limit that needs, the day
// the current limit runs out, how the limit moved this month, and the chart.
// Pure functions: no gi:// imports, so they can be unit-tested with plain node.
//
// Chart x axis: x = 0 is the start of the month, where usage is 0, and day d's
// sample sits at x = d (the end of that day). Today counts as a whole elapsed
// day, as in pace.js, so the projection is the month-to-date line from (0, 0)
// through today, extended to the month's end, and the daily average it uses is
// the one the provider block shows.

const NONE = '—';
const EPSILON = 1e-9;
const HEADROOM = 1.05; // keep the highest line off the chart's top edge
const NICE_STEPS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 10];

function isAmount(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function positiveOrNull(value) {
    return isAmount(value) && value > 0 ? value : null;
}

// Usage resets on the 1st, so within a month `used` never goes down. A sample
// higher than a later one is the previous month's total read before the
// provider reset (e.g. fetched just after local midnight): drop it.
function dropStale(samples) {
    const kept = [];
    let floor = Infinity;
    for (const sample of [...samples].reverse()) {
        if (sample.used > floor)
            continue;
        kept.push(sample);
        floor = sample.used;
    }
    return kept.reverse();
}

// Recorded days of this month (history.js cycleSamples) with today's sample
// replaced by the live `usage`, stale ones dropped. Days after today (a clock
// that was wrong) are ignored. → [{day, used, limit}], today last.
export function trendSamples(samples, usage, cycle) {
    const today = cycle.elapsedDays;
    const past = samples.filter(sample => sample.day < today && isAmount(sample.used));
    const limit = isAmount(usage.limit) ? usage.limit : null;
    return dropStale([...past, {day: today, used: usage.used, limit}]);
}

// Month-end usage at the month-to-date daily average.
export function projectedUsage(used, cycle) {
    if (!isAmount(used) || cycle.elapsedDays <= 0)
        return null;
    return used / cycle.elapsedDays * cycle.totalDays;
}

// Day of the month on which usage reaches `limit` at the month-to-date daily
// average. 0: already reached. null: it lasts the month, or nothing to go on.
export function exhaustionDay(used, limit, cycle) {
    if (!isAmount(used) || positiveOrNull(limit) === null || cycle.elapsedDays <= 0)
        return null;
    if (used >= limit)
        return 0;
    if (used === 0)
        return null;
    const day = Math.ceil(limit * cycle.elapsedDays / used - EPSILON);
    return day <= cycle.totalDays ? day : null;
}

// {projected, required, limit, shortfall, exhaustionDay} for live `usage`.
// required: projected month-end usage rounded up to a whole dollar / credit.
// shortfall: required - limit, > 0 when the limit must go up; null without a limit.
export function limitForecast(usage, cycle) {
    const projected = projectedUsage(usage.used, cycle);
    if (projected === null)
        return null;
    const required = Math.ceil(projected - EPSILON);
    const limit = positiveOrNull(usage.limit);
    return {
        projected,
        required,
        limit,
        shortfall: limit === null ? null : required - limit,
        exhaustionDay: exhaustionDay(usage.used, limit, cycle),
    };
}

// How the limit moved over this month's samples: {first, last, changes}, or
// null when it never changed (or was never known).
export function limitChanges(samples) {
    const limits = samples.map(sample => sample.limit).filter(isAmount);
    const changes = limits.filter((limit, i) => i > 0 && limit !== limits[i - 1]).length;
    return changes > 0 ? {first: limits[0], last: limits.at(-1), changes} : null;
}

// Smallest 1/1.2/1.5/2/2.5/3/4/5/6/7/8 × 10^n at or above `value`; 1 for nothing.
export function niceCeil(value) {
    if (!(value > 0))
        return 1;
    const magnitude = 10 ** Math.floor(Math.log10(value));
    const step = NICE_STEPS.find(s => s * magnitude >= value - EPSILON * magnitude);
    return Number((step * magnitude).toPrecision(12));
}

// Step line of the limit: each recorded day holds its limit over (day - 1, day],
// carried across days with no sample. → [{x, y}], empty without any limit.
function limitPath(samples) {
    const points = [];
    let previous = null;
    for (const {day, limit} of samples) {
        if (limit === null)
            continue;
        if (previous === null)
            points.push({x: day - 1, y: limit});
        else if (limit !== previous)
            points.push({x: day - 1, y: previous}, {x: day - 1, y: limit});
        points.push({x: day, y: limit});
        previous = limit;
    }
    return points;
}

// Everything the chart draws, in data units (x: days, y: dollars / credits).
// samples: trendSamples() output, today last. forecast: limitForecast() of today.
// → {totalDays, yMax, usage, limit, limitAhead, projection, exhaustion}
//   usage, limit: [{x, y}] solid lines; limitAhead, projection: [{x, y}] from
//   today to the month's end, or null on the last day; exhaustion: {x, y} where
//   the projection crosses the current limit, or null.
export function trendChartModel(samples, forecast, cycle) {
    const today = samples.at(-1);
    const totalDays = cycle.totalDays;
    const hasAhead = today.day < totalDays;

    const usage = [{x: 0, y: 0}, ...samples.map(({day, used}) => ({x: day, y: used}))];
    const limit = limitPath(samples);
    const limitAhead = hasAhead && today.limit !== null
        ? [{x: today.day, y: today.limit}, {x: totalDays, y: today.limit}]
        : null;
    const projection = hasAhead && forecast
        ? [{x: today.day, y: today.used}, {x: totalDays, y: forecast.projected}]
        : null;
    const exhaustion = forecast?.exhaustionDay && forecast.limit !== null
        ? {x: forecast.limit * cycle.elapsedDays / today.used, y: forecast.limit}
        : null;

    const highest = Math.max(...[...usage, ...limit, ...(projection ?? [])].map(point => point.y));
    return {totalDays, yMax: niceCeil(highest * HEADROOM), usage, limit, limitAhead, projection, exhaustion};
}

// Chart x (days) → pixels across a plot `width` wide, inset by `inset` on both
// sides (lib/chart.js keeps its end dots inside the canvas that way).
export function plotX(x, totalDays, width, inset) {
    return inset + x / totalDays * (width - 2 * inset);
}

// The chart's x-axis labels: the month's first and last day at the ends, and
// the day under each dot: today (the usage dot) and the day the current limit
// runs out (the exhaustion dot). Dot labels come first, and a label whose x is
// within `minGap` days of one already kept is dropped, so they never overlap.
// chart: {totalDays, today: day, exhaustion: {x, day} | null}.
// → [{kind: 'today' | 'exhaustion' | 'start' | 'end', anchor: 'center' | 'start' | 'end', x, text}]
export function axisLabels({totalDays, today, exhaustion}, minGap) {
    const candidates = [
        {kind: 'today', anchor: 'center', x: today, day: today},
        exhaustion ? {kind: 'exhaustion', anchor: 'center', x: exhaustion.x, day: exhaustion.day} : null,
        {kind: 'start', anchor: 'start', x: 0, day: 1},
        {kind: 'end', anchor: 'end', x: totalDays, day: totalDays},
    ];
    const kept = [];
    for (const label of candidates) {
        if (label && kept.every(other => Math.abs(other.x - label.x) >= minGap))
            kept.push(label);
    }
    return kept.map(({kind, anchor, x, day}) => ({kind, anchor, x, text: `${day}일`}));
}

// Left edge of a label `width` wide in a row `rowWidth` wide: the ends sit on
// the row's edges, a dot label centers on `centerX` without leaving the row.
export function axisLabelLeft(anchor, centerX, width, rowWidth) {
    if (anchor === 'start')
        return 0;
    if (anchor === 'end')
        return rowWidth - width;
    return Math.max(0, Math.min(rowWidth - width, centerX - width / 2));
}

// Claude: "$413" / "$112.50" (cents only when there are any), Codex: "6200".
export function amountText(provider, value) {
    if (!isAmount(value))
        return NONE;
    if (provider !== 'claude')
        return String(Math.round(value));
    const fixed = value.toFixed(2);
    return `$${fixed.endsWith('.00') ? fixed.slice(0, -3) : fixed}`;
}

// The block's text rows. forecast: limitForecast() result.
// → {required, limit, gap, isShort, exhaustion}
export function forecastTexts(provider, forecast, cycle) {
    const unit = provider === 'claude' ? '' : ' 크레딧';
    const {required, limit, shortfall, exhaustionDay: day} = forecast;

    let gap = '';
    if (shortfall !== null)
        gap = shortfall > 0 ? `${amountText(provider, shortfall)} 증액 필요` : `${amountText(provider, -shortfall)} 여유`;

    let exhaustion = '';
    if (day === 0)
        exhaustion = '현재 한도 도달';
    else if (day !== null)
        exhaustion = `${cycle.startsAt.getMonth() + 1}월 ${day}일 현재 한도 소진 예상`;
    else if (limit !== null)
        exhaustion = '월말까지 현재 한도로 충분';

    return {
        required: `${amountText(provider, required)}${unit}`,
        limit: `현재 한도 ${limit === null ? NONE : amountText(provider, limit)}`,
        gap,
        isShort: shortfall !== null && shortfall > 0,
        exhaustion,
    };
}

// "이번 달 한도 $200 → $300 · 변경 2회"
export function limitChangesText(provider, changes) {
    return `이번 달 한도 ${amountText(provider, changes.first)} → ${amountText(provider, changes.last)} · 변경 ${changes.changes}회`;
}
