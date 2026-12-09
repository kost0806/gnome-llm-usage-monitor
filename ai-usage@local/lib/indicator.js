// Panel button (two icon+capsule groups) and its dropdown menu.
// Rendering only: state, timers, fetching and history live in extension.js.
//
// Provider state shape: {data: {used, limit, resetsAt} | null, error: string | null, loading: boolean}

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {
    DisplayMode,
    capsuleText,
    fillColor,
    fillWidthPx,
    footerText,
    gauge,
    hexToRgb,
    menuAmountText,
    percentLabel,
    percentOf,
    resetText,
    shownExpected,
} from './format.js';
import {
    cycleDaysText,
    dailyAverageText,
    expectedPercent,
    monthCycle,
    paceText,
    remainingPaceText,
} from './pace.js';
import {PLOT_INSET_PX, TREND_COLORS, paintLegendKey, paintTrendChart} from './chart.js';
import {
    amountText,
    axisLabelLeft,
    axisLabels,
    plotX,
    forecastTexts,
    limitChanges,
    limitChangesText,
    limitForecast,
    trendChartModel,
    trendSamples,
} from './forecast.js';
import {cycleKey, cycleSamples} from './history.js';
import {HistoryDialog} from './historyDialog.js';

const ICON_SIZE = 16;
const BAR_WIDTH_PX = 300;
const CHART_HEIGHT_PX = 80;
const LEGEND_KEY_WIDTH_PX = 14;
const LEGEND_KEY_HEIGHT_PX = 10;
const TICK_WIDTH_PX = 2; // must match .ai-usage-bar-tick width in stylesheet.css
const TICK_TOP_PX = -3;
const TRACK_COLOR = '#ffffff';
const TRACK_ALPHA = 0.22;
const STALE_OPACITY = 128; // 50%
const LOADING_TEXT = '…';
const MISSING_TEXT = '—';
const UNSELECTED_ORNAMENT = PopupMenu.Ornament.NO_DOT ?? PopupMenu.Ornament.NONE;
const HISTORY_LINK_TEXT = '사용·한도 이력';
const LINK_ICON_SIZE = 12;

const TREND_LEGEND = Object.freeze([
    Object.freeze({kind: 'usage', text: '사용량'}),
    Object.freeze({kind: 'projection', text: '예상'}),
    Object.freeze({kind: 'limit', text: '한도'}),
]);

export const PROVIDERS = Object.freeze([
    Object.freeze({key: 'claude', title: 'Claude', icon: 'claude.svg'}),
    Object.freeze({key: 'codex', title: 'Codex', icon: 'codex.svg'}),
]);

// Missing icon file must not break the extension: fall back to a themed icon.
function createIcon(iconDir, fileName) {
    const file = iconDir.get_child(fileName);
    const gicon = file.query_exists(null)
        ? new Gio.FileIcon({file})
        : new Gio.ThemedIcon({name: 'dialog-question-symbolic'});
    return new St.Icon({gicon, icon_size: ICON_SIZE, y_align: Clutter.ActorAlign.CENTER});
}

function displayScale() {
    return St.ThemeContext.get_for_stage(global.stage).scale_factor;
}

// Canvas sized in CSS px whose repaint hands a cairo context to `paint`.
function createCanvas(widthPx, heightPx, paint) {
    const canvas = new St.DrawingArea({
        style: `width: ${widthPx}px; height: ${heightPx}px;`,
        x_expand: false,
        x_align: Clutter.ActorAlign.START,
        y_align: Clutter.ActorAlign.CENTER,
    });
    canvas.connect('repaint', area => {
        const cr = area.get_context();
        const [width, height] = area.get_surface_size();
        paint(cr, width, height, displayScale());
        cr.$dispose();
    });
    return canvas;
}

// Overage / shortfall highlight.
function setOver(label, isOver) {
    if (isOver)
        label.add_style_class_name('ai-usage-over');
    else
        label.remove_style_class_name('ai-usage-over');
}

function isStale(state) {
    return state.error !== null && state.data !== null;
}

// A capsule-filling layer holding a centered label.
function createCapsuleLayer(labelClass) {
    const label = new St.Label({
        style_class: labelClass,
        x_expand: true,
        y_expand: true,
        x_align: Clutter.ActorAlign.CENTER,
        y_align: Clutter.ActorAlign.CENTER,
    });
    const layer = new St.Widget({
        layout_manager: new Clutter.BinLayout(),
        x_expand: true,
        y_expand: true,
    });
    layer.add_child(label);
    return [layer, label];
}

// Pill outline spanning the whole width × height box.
function pillPath(cr, width, height) {
    const radius = Math.min(width, height) / 2;
    cr.newPath();
    cr.arc(radius, height / 2, radius, Math.PI / 2, 3 * Math.PI / 2);
    cr.arc(width - radius, height / 2, radius, -Math.PI / 2, Math.PI / 2);
    cr.closePath();
}

// Fill capsule (design 2d): the pill itself is the bar. Track and fill are
// painted on one canvas with the fill clipped to the track's pill outline, so
// the fill can never stick out of the track. The same label is drawn twice:
// white on the track, and black clipped to the fill width, so the text color
// flips exactly at the fill edge.
class UsageCapsule {
    constructor() {
        this._percent = null;
        this._color = fillColor(null);
        // BinLayout gives every layer the capsule's full box. Explicit
        // x/y_expand stops the layers' expand from stretching the pill.
        this.actor = new St.Widget({
            style_class: 'ai-usage-capsule',
            layout_manager: new Clutter.BinLayout(),
            x_expand: false,
            y_expand: false,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._canvas = new St.DrawingArea({x_expand: true, y_expand: true});
        this._canvas.connect('repaint', area => this._repaint(area));
        const [base, baseLabel] = createCapsuleLayer('ai-usage-capsule-text');
        const [front, frontLabel] = createCapsuleLayer('ai-usage-capsule-text ai-usage-capsule-text-filled');
        this._front = front;
        this._front.visible = false;
        [this._canvas, base, front].forEach(child => this.actor.add_child(child));
        this._labels = [baseLabel, frontLabel];
    }

    // percent: share to fill (format.js gauge), null → empty track.
    set(text, percent, color = fillColor(percent)) {
        this._labels.forEach(label => {
            label.text = text;
        });
        this._percent = percent;
        this._color = color;
        this._canvas.queue_repaint();
    }

    // Runs on every allocation and queue_repaint(); sizes are actor pixels.
    _repaint(area) {
        const cr = area.get_context();
        const [width, height] = area.get_surface_size();
        const fillWidth = fillWidthPx(this._percent, width);

        pillPath(cr, width, height);
        cr.clip();
        cr.setSourceRGBA(...hexToRgb(TRACK_COLOR), TRACK_ALPHA);
        cr.paint();
        if (fillWidth > 0) {
            // Square right edge while partial; the pill clip rounds it at 100%.
            cr.rectangle(0, 0, fillWidth, height);
            cr.setSourceRGB(...hexToRgb(this._color));
            cr.fill();
        }
        cr.$dispose();

        // The front layer shares the canvas box, so the same pixels apply.
        this._front.visible = fillWidth > 0;
        this._front.set_clip(0, 0, fillWidth, height);
    }
}

class PanelGroup {
    constructor(provider, iconDir) {
        this._provider = provider;
        this.actor = new St.BoxLayout({style_class: 'ai-usage-group'});
        this.actor.add_child(createIcon(iconDir, provider.icon));
        this._capsule = new UsageCapsule();
        this._capsule.set(LOADING_TEXT, null);
        this.actor.add_child(this._capsule.actor);
    }

    update(state, mode) {
        if (!state.data) {
            this._capsule.set(state.error ? MISSING_TEXT : LOADING_TEXT, null);
            this.actor.opacity = 255;
            return;
        }
        const {percent, color} = gauge(state.data, mode);
        this._capsule.set(capsuleText(this._provider.key, state.data, mode), percent, color);
        this.actor.opacity = isStale(state) ? STALE_OPACITY : 255;
    }
}

// Menu bar with the expected-pace tick (design F). Default FixedLayout so the
// fill stays anchored at x=0 and the tick can stick out above the 4px track.
class ProgressBar {
    constructor() {
        this.actor = new St.Widget({
            style_class: 'ai-usage-bar',
            style: `width: ${BAR_WIDTH_PX}px;`,
            x_expand: false,
            x_align: Clutter.ActorAlign.START,
        });
        this._fill = new St.Widget({style_class: 'ai-usage-bar-fill'});
        this._tick = new St.Widget({style_class: 'ai-usage-bar-tick', visible: false});
        this.actor.add_child(this._fill);
        this.actor.add_child(this._tick);
        this.set(null, null);
    }

    // percent null → empty track; expected null → no tick. Both in the terms
    // the bar fills by (format.js gauge / shownExpected).
    set(percent, expected, color = fillColor(percent)) {
        // CSS px so St applies the display scale factor.
        this._fill.set_style(
            `width: ${fillWidthPx(percent, BAR_WIDTH_PX)}px; background-color: ${color};`);

        this._tick.visible = expected !== null;
        if (expected === null)
            return;
        // set_position takes actor pixels, not CSS px: apply the scale by hand.
        const scale = displayScale();
        const x = fillWidthPx(expected, BAR_WIDTH_PX) - TICK_WIDTH_PX / 2;
        this._tick.set_position(x * scale, TICK_TOP_PX * scale);
    }
}

// "기댓값 45% · 3%p 여유" on the left (overage highlighted), optional extra text on the right.
class PaceRow {
    constructor() {
        this.actor = new St.BoxLayout({style_class: 'ai-usage-dim', x_expand: true});
        this._expected = new St.Label();
        this._gap = new St.Label({x_expand: true});
        this._extra = new St.Label();
        [this._expected, this._gap, this._extra].forEach(label => this.actor.add_child(label));
    }

    // pace: paceText / remainingPaceText result, null → row hidden.
    set(pace, extraText = '') {
        this.actor.visible = pace !== null;
        if (pace === null)
            return;
        this._expected.text = `${pace.expected} · `;
        this._gap.text = pace.gap;
        setOver(this._gap, pace.isOver);
        this._extra.text = extraText;
    }
}

function createMenuBlock() {
    const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
    const column = new St.BoxLayout({
        style_class: 'ai-usage-block',
        orientation: Clutter.Orientation.VERTICAL,
        x_expand: true,
    });
    item.add_child(column);
    return [item, column];
}

class ProviderBlock {
    constructor(provider, iconDir) {
        this._provider = provider;
        const [item, column] = createMenuBlock();
        this.item = item;

        const header = new St.BoxLayout({style_class: 'ai-usage-block-header'});
        header.add_child(createIcon(iconDir, provider.icon));
        header.add_child(new St.Label({text: provider.title, y_align: Clutter.ActorAlign.CENTER}));

        const amountRow = new St.BoxLayout({x_expand: true});
        this._amount = new St.Label({text: LOADING_TEXT, style_class: 'ai-usage-value', x_expand: true});
        this._percent = new St.Label({text: '', style_class: 'ai-usage-value'});
        amountRow.add_child(this._amount);
        amountRow.add_child(this._percent);

        this._bar = new ProgressBar();
        this._pace = new PaceRow();
        this._reset = new St.Label({style_class: 'ai-usage-dim', visible: false});
        this._error = new St.Label({style_class: 'ai-usage-error', visible: false});

        [header, amountRow, this._bar.actor, this._pace.actor, this._reset, this._error]
            .forEach(child => column.add_child(child));
    }

    // Usage mode: percents. Remaining mode: the provider's own unit.
    _paceOf(data, used, expected, cycle, mode) {
        if (used === null)
            return null;
        return mode === DisplayMode.REMAINING
            ? remainingPaceText(this._provider.key, data, cycle)
            : paceText(used, expected);
    }

    // mode: format.js DisplayMode.
    update(state, cycle, mode) {
        const {data, error} = state;
        const used = data ? percentOf(data) : null;
        const shown = data ? gauge(data, mode) : {percent: null, color: fillColor(null)};
        const expected = expectedPercent(cycle);
        if (data) {
            this._amount.text = menuAmountText(this._provider.key, data, mode);
            this._percent.text = percentLabel(shown.percent);
        } else {
            this._amount.text = error ? MISSING_TEXT : LOADING_TEXT;
            this._percent.text = '';
        }
        this._bar.set(shown.percent, used !== null ? shownExpected(expected, mode) : null, shown.color);
        this._pace.set(this._paceOf(data, used, expected, cycle, mode),
            data ? dailyAverageText(this._provider.key, data.used, cycle.elapsedDays) : '');

        // Codex reports its own reset time; otherwise the cycle ends on the next 1st.
        this._reset.text = data
            ? `${resetText(data.resetsAt ?? cycle.endsAt)} · ${cycleDaysText(cycle)}`
            : '';
        this._reset.visible = data !== null;

        this._error.text = error ?? '';
        this._error.visible = error !== null;
    }
}

// Swatch + name for the trend chart's legend and the exhaustion row.
// → [box, key, label]
function createLegendItem(kind, text) {
    const box = new St.BoxLayout({style_class: 'ai-usage-legend-item'});
    const key = createCanvas(LEGEND_KEY_WIDTH_PX, LEGEND_KEY_HEIGHT_PX,
        (cr, width, height, scale) => paintLegendKey(cr, width, height, kind, scale));
    const label = new St.Label({text, y_align: Clutter.ActorAlign.CENTER});
    box.add_child(key);
    box.add_child(label);
    return [box, key, label];
}

// Row as wide as the chart, so its two ends line up with the chart's.
// → [row, left, right]
function createChartWideRow(styleClass, left, right) {
    const row = new St.BoxLayout({style_class: styleClass, style: `width: ${BAR_WIDTH_PX}px;`});
    left.x_expand = true;
    row.add_child(left);
    row.add_child(right);
    return [row, left, right];
}

// Places each x-axis label under its point of the chart (forecast.js
// axisLabelLeft). The row's width comes from its style; a label's x is in
// chart days and maps onto the row like the chart maps it onto the canvas.
const AxisLayout = GObject.registerClass(
class AxisLayout extends Clutter.LayoutManager {
    _init() {
        super._init();
        this._totalDays = 1;
        this._placements = new Map();
    }

    // placements: Map(label → {anchor, x}) for the labels shown.
    place(totalDays, placements) {
        this._totalDays = totalDays;
        this._placements = placements;
        this.layout_changed();
    }

    vfunc_get_preferred_width(_container, _forHeight) {
        return [0, 0];
    }

    vfunc_get_preferred_height(container, _forWidth) {
        const heights = container.get_children()
            .filter(child => child.visible)
            .map(child => child.get_preferred_height(-1)[1]);
        const height = Math.max(0, ...heights);
        return [height, height];
    }

    vfunc_allocate(container, box) {
        const rowWidth = box.get_width();
        const inset = PLOT_INSET_PX * displayScale();
        for (const child of container.get_children()) {
            const placement = this._placements.get(child);
            if (!child.visible || !placement)
                continue;
            const [, width] = child.get_preferred_width(-1);
            const [, height] = child.get_preferred_height(width);
            const center = plotX(placement.x, this._totalDays, rowWidth, inset);
            const left = Math.round(box.x1 + axisLabelLeft(placement.anchor, center, width, rowWidth));
            const childBox = new Clutter.ActorBox();
            childBox.x1 = left;
            childBox.y1 = box.y1;
            childBox.x2 = left + width;
            childBox.y2 = box.y1 + height;
            child.allocate(childBox);
        }
    }
});

// Labels no closer than this (CSS px, about one "31일" plus a gap) to each other.
const AXIS_LABEL_MIN_GAP_PX = 32;
const AXIS_LABEL_STYLES = Object.freeze({
    exhaustion: `color: ${TREND_COLORS.exhaustion};`,
    start: '',
    end: '',
});

// Chart x axis: "1일" and the month's last day at the ends, and the day the
// current limit runs out under the exhaustion dot (yellow).
class AxisRow {
    constructor() {
        this._layout = new AxisLayout();
        this.actor = new St.Widget({
            style_class: 'ai-usage-dim',
            style: `width: ${BAR_WIDTH_PX}px;`,
            layout_manager: this._layout,
            x_expand: false,
            x_align: Clutter.ActorAlign.START,
        });
        this._labels = {};
        for (const [kind, style] of Object.entries(AXIS_LABEL_STYLES)) {
            this._labels[kind] = new St.Label({style});
            this.actor.add_child(this._labels[kind]);
        }
    }

    // chart: forecast.js axisLabels() input.
    set(chart) {
        const pxPerDay = (BAR_WIDTH_PX - 2 * PLOT_INSET_PX) / chart.totalDays;
        const shown = axisLabels(chart, AXIS_LABEL_MIN_GAP_PX / pxPerDay);
        const placements = new Map();
        for (const [kind, label] of Object.entries(this._labels)) {
            const entry = shown.find(item => item.kind === kind);
            label.visible = entry !== undefined;
            if (!entry)
                continue;
            label.text = entry.text;
            placements.set(label, {anchor: entry.anchor, x: entry.x});
        }
        this._layout.place(chart.totalDays, placements);
    }
}

// Clickable dim line with a "›": "이번 달 한도 $200 → $400 · 변경 2회", or
// "사용·한도 이력" in a month without changes. Opens the history dialog.
function createHistoryLink(onClick) {
    const box = new St.BoxLayout({x_expand: true});
    const label = new St.Label({x_expand: true, y_align: Clutter.ActorAlign.CENTER});
    box.add_child(label);
    box.add_child(new St.Icon({icon_name: 'go-next-symbolic', icon_size: LINK_ICON_SIZE,
        y_align: Clutter.ActorAlign.CENTER}));
    const button = new St.Button({
        style_class: 'ai-usage-link ai-usage-dim',
        child: box,
        x_expand: true,
        can_focus: true,
    });
    button.connect('clicked', onClick);
    return [button, label];
}

// "한도 추이": one provider's usage and limit over the month (the limit as a
// step line, so each increase shows), the month-end projection, the limit it
// needs and the day the current one runs out (lib/forecast.js).
class TrendBlock {
    // onOpenHistory(): the history line was clicked.
    constructor(iconDir, onOpenHistory) {
        const [item, column] = createMenuBlock();
        this.item = item;
        this._model = null;

        const header = new St.BoxLayout({style_class: 'ai-usage-block-header'});
        this._icons = {};
        for (const provider of PROVIDERS) {
            this._icons[provider.key] = createIcon(iconDir, provider.icon);
            header.add_child(this._icons[provider.key]);
        }
        this._title = new St.Label({y_align: Clutter.ActorAlign.CENTER});
        header.add_child(this._title);

        this._message = new St.Label({style_class: 'ai-usage-dim'});
        this._body = new St.BoxLayout({
            style_class: 'ai-usage-block',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });

        // Top gridline value on the left, legend on the right.
        const legend = new St.BoxLayout({style_class: 'ai-usage-legend'});
        TREND_LEGEND.forEach(({kind, text}) => legend.add_child(createLegendItem(kind, text)[0]));
        const [scaleRow, scale] = createChartWideRow('ai-usage-dim', new St.Label(), legend);
        this._scale = scale;

        this._chart = createCanvas(BAR_WIDTH_PX, CHART_HEIGHT_PX, (cr, width, height, scaleFactor) => {
            if (this._model)
                paintTrendChart(cr, width, height, this._model, scaleFactor);
        });

        this._axis = new AxisRow();

        const requiredRow = new St.BoxLayout({x_expand: true});
        requiredRow.add_child(new St.Label({text: '월말 예상 필요 한도', x_expand: true}));
        this._required = new St.Label({style_class: 'ai-usage-value ai-usage-strong'});
        requiredRow.add_child(this._required);

        const limitRow = new St.BoxLayout({style_class: 'ai-usage-dim', x_expand: true});
        this._limit = new St.Label();
        this._gap = new St.Label();
        limitRow.add_child(this._limit);
        limitRow.add_child(this._gap);

        [this._exhaustionRow, this._exhaustionKey, this._exhaustion] = createLegendItem('exhaustion', '');
        this._exhaustionRow.add_style_class_name('ai-usage-dim');

        // Outside the body, so the history stays reachable while a fetch fails.
        [this._historyLink, this._changes] = createHistoryLink(onOpenHistory);
        this._changes.text = HISTORY_LINK_TEXT;

        [scaleRow, this._chart, this._axis.actor, requiredRow, limitRow, this._exhaustionRow]
            .forEach(child => this._body.add_child(child));
        [header, this._message, this._body, this._historyLink].forEach(child => column.add_child(child));
    }

    // provider: PROVIDERS entry. state: its ProviderState (a stale value still
    // counts: the provider block shows the error). samples: this month's
    // history (history.js cycleSamples).
    update(provider, state, samples, cycle) {
        const {key} = provider;
        this._title.text = `${provider.title} 한도 추이`;
        Object.entries(this._icons).forEach(([iconKey, icon]) => {
            icon.visible = iconKey === key;
        });

        const usage = state.data;
        const forecast = usage ? limitForecast(usage, cycle) : null;
        this._body.visible = forecast !== null;
        this._message.visible = forecast === null;
        if (forecast === null) {
            this._message.text = state.error ? MISSING_TEXT : LOADING_TEXT;
            this._model = null;
            this._changes.text = HISTORY_LINK_TEXT;
            return;
        }

        const series = trendSamples(samples, usage, cycle);
        this._model = trendChartModel(series, forecast, cycle);
        this._chart.queue_repaint();
        this._scale.text = amountText(key, this._model.yMax);
        const {exhaustion} = this._model;
        this._axis.set({
            totalDays: cycle.totalDays,
            exhaustion: exhaustion ? {x: exhaustion.x, day: forecast.exhaustionDay} : null,
        });

        const texts = forecastTexts(key, forecast, cycle);
        this._required.text = texts.required;
        this._limit.text = texts.gap ? `${texts.limit} · ` : texts.limit;
        this._gap.text = texts.gap;
        setOver(this._gap, texts.isShort);

        this._exhaustionRow.visible = texts.exhaustion !== '';
        this._exhaustionKey.visible = this._model.exhaustion !== null;
        this._exhaustion.text = texts.exhaustion;
        setOver(this._exhaustion, forecast.exhaustionDay === 0);

        const changes = limitChanges(series);
        this._changes.text = changes ? limitChangesText(key, changes) : HISTORY_LINK_TEXT;
    }
}

// "표시할 AI" section: one switch per provider. The last enabled provider's
// switch is insensitive, so at least one provider always stays on.
class ProviderSwitches {
    constructor(menu, onToggle) {
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem('표시할 AI'));
        this._switches = {};
        for (const provider of PROVIDERS) {
            const item = new PopupMenu.PopupSwitchMenuItem(provider.title, true);
            item.connect('toggled', (_item, isOn) => onToggle(provider.key, isOn));
            menu.addMenuItem(item);
            this._switches[provider.key] = item;
        }
    }

    update(enabled) {
        for (const [key, item] of Object.entries(this._switches)) {
            const isOn = enabled.includes(key);
            item.setToggleState(isOn);
            item.setSensitive(!(isOn && enabled.length === 1));
        }
    }
}

// One-of-many section under a labelled separator; the chosen item has a dot.
// choices: [{key, title}]. Hidden while fewer than two choices are available.
class ChoiceSection {
    constructor(menu, heading, choices, onSelect) {
        this._heading = new PopupMenu.PopupSeparatorMenuItem(heading);
        menu.addMenuItem(this._heading);
        this._items = {};
        for (const {key, title} of choices) {
            const item = new PopupMenu.PopupMenuItem(title);
            item.connect('activate', () => onSelect(key));
            menu.addMenuItem(item);
            this._items[key] = item;
        }
    }

    // available: keys whose items show (default: all).
    update(selected, available = Object.keys(this._items)) {
        const isShown = available.length > 1;
        this._heading.visible = isShown;
        for (const [key, item] of Object.entries(this._items)) {
            item.visible = isShown && available.includes(key);
            item.setOrnament(key === selected ? PopupMenu.Ornament.DOT : UNSELECTED_ORNAMENT);
        }
    }
}

const DISPLAY_MODE_CHOICES = Object.freeze([
    Object.freeze({key: DisplayMode.USAGE, title: '사용률'}),
    Object.freeze({key: DisplayMode.REMAINING, title: '남은 크레딧'}),
]);

// "설정" submenu: which providers show, which one the limit trend follows
// ("한도 추이 대상", hidden while only one is enabled) and how usage is shown
// ("표시 방식"). Sections under labelled separators rather than nested
// submenus, which GNOME Shell's popup menus do not support well.
class SettingsMenu {
    constructor({onToggle, onSelectTrend, onSelectDisplayMode}) {
        this.item = new PopupMenu.PopupSubMenuMenuItem('설정');
        const {menu} = this.item;
        this._switches = new ProviderSwitches(menu, onToggle);
        this._trendTarget = new ChoiceSection(menu, '한도 추이 대상',
            PROVIDERS.map(({key, title}) => ({key, title})), onSelectTrend);
        this._displayMode = new ChoiceSection(menu, '표시 방식', DISPLAY_MODE_CHOICES, onSelectDisplayMode);
    }

    update({enabled, trendProvider, displayMode}) {
        this._switches.update(enabled);
        this._trendTarget.update(trendProvider, enabled);
        this._displayMode.update(displayMode);
    }
}

export const UsageIndicator = GObject.registerClass(
class UsageIndicator extends PanelMenu.Button {
    // callbacks.onRefresh(): "지금 새로고침" was picked.
    // callbacks.onToggle(key, isOn): a provider switch in "설정" was flipped.
    // callbacks.onSelectTrend(key): a provider was picked in "한도 추이 대상".
    // callbacks.onSelectDisplayMode(mode): a mode was picked in "표시 방식".
    _init(iconDir, callbacks) {
        super._init(0.5, 'AI Usage', false);

        const panelBox = new St.BoxLayout({style_class: 'ai-usage-panel'});
        this._groups = {};
        this._blocks = {};
        for (const provider of PROVIDERS) {
            this._groups[provider.key] = new PanelGroup(provider, iconDir);
            panelBox.add_child(this._groups[provider.key].actor);

            this._blocks[provider.key] = new ProviderBlock(provider, iconDir);
            this.menu.addMenuItem(this._blocks[provider.key].item);
        }
        this.add_child(panelBox);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this._snapshot = null;
        this._trendProvider = null;
        this._historyDialog = null;
        this._trend = new TrendBlock(iconDir, () => this._openHistory());
        this.connect('destroy', () => this._historyDialog?.close());
        this.menu.addMenuItem(this._trend.item);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._settingsMenu = new SettingsMenu(callbacks);
        this.menu.addMenuItem(this._settingsMenu.item);

        this._footer = new PopupMenu.PopupMenuItem('', {reactive: false, can_focus: false});
        this._footer.label.add_style_class_name('ai-usage-dim');
        this.menu.addMenuItem(this._footer);

        const refreshItem = new PopupMenu.PopupMenuItem('지금 새로고침');
        refreshItem.connect('activate', () => callbacks.onRefresh());
        this.menu.addMenuItem(refreshItem);
    }

    // History dialog for the trend block's provider, over the closed menu.
    _openHistory() {
        this.menu.close();
        if (this._historyDialog || !this._snapshot)
            return;
        this._historyDialog = new HistoryDialog({
            providers: PROVIDERS,
            providerKey: this._trendProvider,
            snapshot: this._snapshot,
            onClosed: () => {
                this._historyDialog = null;
            },
        });
        this._historyDialog.open();
    }

    // states: {[key]: ProviderState} for the enabled providers only.
    // enabled: enabled provider keys (lib/providers.js).
    // trendProvider: enabled key the trend block follows. history: history.js shape.
    // displayMode: format.js DisplayMode for the capsules and provider blocks.
    update({states, enabled, trendProvider, displayMode, history, lastRefreshAt, nextRefreshAt}) {
        const now = new Date();
        const cycle = monthCycle(now);
        for (const {key} of PROVIDERS) {
            const isShown = enabled.includes(key) && states[key] !== undefined;
            this._groups[key].actor.visible = isShown;
            this._blocks[key].item.visible = isShown;
            if (!isShown)
                continue;
            this._groups[key].update(states[key], displayMode);
            this._blocks[key].update(states[key], cycle, displayMode);
        }
        this._settingsMenu.update({enabled, trendProvider, displayMode});
        const trendState = states[trendProvider];
        this._trend.item.visible = trendState !== undefined;
        if (trendState) {
            this._trend.update(PROVIDERS.find(provider => provider.key === trendProvider), trendState,
                cycleSamples(history, trendProvider, cycleKey(now)), cycle);
        }
        this._footer.label.text = footerText(lastRefreshAt, nextRefreshAt);

        this._snapshot = {history, states, enabled};
        this._trendProvider = trendProvider;
        this._historyDialog?.update(this._snapshot);
    }
});
