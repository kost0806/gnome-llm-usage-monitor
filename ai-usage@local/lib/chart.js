// Cairo painting for the limit-trend chart and its legend keys. Takes a cairo
// context, so the same code draws on an St.DrawingArea in the shell and on an
// offscreen ImageSurface under plain gjs. Sizes are actor pixels; `scale` is
// the display scale factor, applied to every line width, dash and radius.

import Cairo from 'cairo';

import {plotX} from './forecast.js';
import {hexToRgb} from './format.js';

// Usage and limit: categorical blue and orange, checked for color-vision
// separation and contrast on the menu background. The exhaustion dot wears
// the warning color the "증액 필요" text uses.
export const TREND_COLORS = Object.freeze({
    usage: '#338ced',
    limit: '#e76624',
    exhaustion: '#f5c26b',
    grid: '#ffffff',
    surface: '#2a2a2e', // menu background (as .ai-usage-bar-tick's ring)
});

const GRID_ALPHA = 0.14;
const AHEAD_ALPHA = 0.45; // the limit after today: holds only if nobody raises it
const LINE_WIDTH = 2;
const DASH = [4, 3];
const DOT_RADIUS = 4;
const RING_WIDTH = 2;
// Inset so end dots, their rings and round caps stay inside the canvas. The
// x-axis labels under the chart (indicator.js AxisRow) use it to find the dots.
export const PLOT_INSET_PX = DOT_RADIUS + RING_WIDTH;
const PAD = PLOT_INSET_PX;

function setColor(cr, hex, alpha = 1) {
    cr.setSourceRGBA(...hexToRgb(hex), alpha);
}

function strokePath(cr, points, toPx, {color, alpha = 1, dashed = false, scale}) {
    if (!points || points.length < 2)
        return;
    cr.save();
    cr.newPath();
    points.forEach(point => {
        const [x, y] = toPx(point);
        cr.lineTo(x, y);
    });
    setColor(cr, color, alpha);
    cr.setLineWidth(LINE_WIDTH * scale);
    cr.setLineCap(dashed ? Cairo.LineCap.BUTT : Cairo.LineCap.ROUND);
    cr.setLineJoin(Cairo.LineJoin.ROUND);
    if (dashed)
        cr.setDash(DASH.map(length => length * scale), 0);
    cr.stroke();
    cr.restore();
}

// Filled dot with a ring in the surface color, so it reads where it sits on a line.
function paintDot(cr, x, y, color, scale) {
    cr.newPath();
    cr.arc(x, y, (DOT_RADIUS + RING_WIDTH) * scale, 0, 2 * Math.PI);
    setColor(cr, TREND_COLORS.surface);
    cr.fill();
    cr.arc(x, y, DOT_RADIUS * scale, 0, 2 * Math.PI);
    setColor(cr, color);
    cr.fill();
}

// Hairline across the plot at pixel row y, snapped so it stays one pixel sharp.
function paintGridLine(cr, left, right, y, scale) {
    const width = Math.max(1, Math.round(scale));
    const snapped = Math.round(y) + (width % 2) / 2;
    cr.newPath();
    cr.moveTo(left, snapped);
    cr.lineTo(right, snapped);
    setColor(cr, TREND_COLORS.grid, GRID_ALPHA);
    cr.setLineWidth(width);
    cr.stroke();
}

// model: forecast.js trendChartModel(). Baseline is 0, the top gridline is yMax.
export function paintTrendChart(cr, width, height, model, scale = 1) {
    const pad = PAD * scale;
    const [left, right, top, bottom] = [pad, width - pad, pad, height - pad];
    const toPx = ({x, y}) => [
        plotX(x, model.totalDays, width, pad),
        bottom - y / model.yMax * (bottom - top),
    ];

    paintGridLine(cr, left, right, top, scale);
    paintGridLine(cr, left, right, bottom, scale);

    strokePath(cr, model.limitAhead, toPx, {color: TREND_COLORS.limit, alpha: AHEAD_ALPHA, scale});
    strokePath(cr, model.limit, toPx, {color: TREND_COLORS.limit, scale});
    strokePath(cr, model.projection, toPx, {color: TREND_COLORS.usage, dashed: true, scale});
    strokePath(cr, model.usage, toPx, {color: TREND_COLORS.usage, scale});

    paintDot(cr, ...toPx(model.usage.at(-1)), TREND_COLORS.usage, scale);
    if (model.exhaustion)
        paintDot(cr, ...toPx(model.exhaustion), TREND_COLORS.exhaustion, scale);
}

// Legend swatch: 'usage' | 'projection' | 'limit' as a short line, 'exhaustion' as a dot.
export function paintLegendKey(cr, width, height, kind, scale = 1) {
    if (kind === 'exhaustion') {
        cr.newPath();
        cr.arc(width / 2, height / 2, DOT_RADIUS * scale, 0, 2 * Math.PI);
        setColor(cr, TREND_COLORS.exhaustion);
        cr.fill();
        return;
    }
    const y = height / 2;
    const inset = LINE_WIDTH * scale / 2; // room for the round caps
    const color = kind === 'limit' ? TREND_COLORS.limit : TREND_COLORS.usage;
    strokePath(cr, [{x: inset, y}, {x: width - inset, y}], ({x, y: py}) => [x, py],
        {color, dashed: kind === 'projection', scale});
}
