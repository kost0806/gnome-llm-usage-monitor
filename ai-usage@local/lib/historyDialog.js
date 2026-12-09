// "사용·한도 이력" dialog: one provider's recorded days of a month as a table
// (design B: one row per day, newest first; a day whose limit changed is
// tinted and carries a badge). Opened from the limit-trend block's last line.
// The model is lib/historyTable.js; this file only draws it.

import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';

import {KEEP_MONTHS, cycleKey} from './history.js';
import {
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
} from './historyTable.js';
import {monthCycle} from './pace.js';

const CONTENT_WIDTH_PX = 600;
const NAV_ICON_SIZE = 14;
const DISABLED_OPACITY = 90;
const NOTE_TEXT = `하루 한 번(그날 마지막 값) 기록하고 최근 ${KEEP_MONTHS}개월을 보관합니다. `
    + '같은 날 한도를 여러 번 바꾸면 마지막 값만 남고, 기록이 빈 날의 사용량은 다음 기록일에 합쳐집니다.';

// Table columns: CSS px widths that add up to the row's inner width.
const COLUMNS = Object.freeze([
    Object.freeze({key: 'date', title: '날짜', width: 112, align: 'left'}),
    Object.freeze({key: 'used', title: '누적 사용', width: 92, align: 'right'}),
    Object.freeze({key: 'daily', title: '일 사용', width: 124, align: 'right'}),
    Object.freeze({key: 'limit', title: '한도', width: 76, align: 'right'}),
    Object.freeze({key: 'percent', title: '사용률', width: 60, align: 'right'}),
    Object.freeze({key: 'change', title: '한도 변경', width: 108, align: 'right'}),
]);

function cellLabel(column, text, styleClass = '') {
    return new St.Label({
        text,
        style_class: styleClass,
        style: `width: ${column.width}px; text-align: ${column.align};`,
        y_align: Clutter.ActorAlign.CENTER,
    });
}

function column(key) {
    return COLUMNS.find(item => item.key === key);
}

// "일 사용" cell: the amount, after a dim "2일분" when it spans a gap.
function dailyCell(texts) {
    const cell = new St.BoxLayout({style: `width: ${column('daily').width}px;`, style_class: 'ai-usage-history-cell'});
    cell.add_child(new St.Widget({x_expand: true}));
    if (texts.span)
        cell.add_child(new St.Label({text: texts.span, style_class: 'ai-usage-dim ai-usage-history-span'}));
    cell.add_child(new St.Label({text: texts.daily, y_align: Clutter.ActorAlign.CENTER}));
    return cell;
}

function changeCell(texts) {
    const cell = new St.BoxLayout({style: `width: ${column('change').width}px;`});
    cell.add_child(new St.Widget({x_expand: true}));
    if (texts.change) {
        const style = texts.isIncrease ? 'ai-usage-history-badge' : 'ai-usage-history-badge ai-usage-history-badge-down';
        cell.add_child(new St.Label({text: texts.change, style_class: style, y_align: Clutter.ActorAlign.CENTER}));
    }
    return cell;
}

function createRow(provider, month, row) {
    const texts = rowTexts(provider, month, row);
    const actor = new St.BoxLayout({style_class: 'ai-usage-history-row ai-usage-value', x_expand: true});
    if (row.kind === 'missing') {
        actor.add_style_class_name('ai-usage-dim');
        actor.add_child(cellLabel(column('date'), texts.date));
        actor.add_child(new St.Label({text: texts.note, x_expand: true}));
        return actor;
    }
    if (texts.change)
        actor.add_style_class_name('ai-usage-history-row-changed');
    actor.add_child(cellLabel(column('date'), texts.date));
    actor.add_child(cellLabel(column('used'), texts.used));
    actor.add_child(dailyCell(texts));
    actor.add_child(cellLabel(column('limit'), texts.limit));
    actor.add_child(cellLabel(column('percent'), texts.percent));
    actor.add_child(changeCell(texts));
    return actor;
}

function createHeaderRow() {
    const actor = new St.BoxLayout({style_class: 'ai-usage-history-row ai-usage-history-head ai-usage-dim'});
    COLUMNS.forEach(item => actor.add_child(cellLabel(item, item.title)));
    return actor;
}

// Summary card: dim caption over a value. → [card, value]
function createCard(caption) {
    const card = new St.BoxLayout({
        style_class: 'ai-usage-history-card',
        orientation: Clutter.Orientation.VERTICAL,
        x_expand: true,
    });
    const captionLabel = new St.Label({text: caption, style_class: 'ai-usage-dim'});
    const value = new St.Label({style_class: 'ai-usage-history-card-value ai-usage-value'});
    card.add_child(captionLabel);
    card.add_child(value);
    return [card, value, captionLabel];
}

function createNavButton(iconName, onClick) {
    const button = new St.Button({
        style_class: 'ai-usage-history-nav',
        child: new St.Icon({icon_name: iconName, icon_size: NAV_ICON_SIZE}),
        can_focus: true,
    });
    button.connect('clicked', onClick);
    return button;
}

function setEnabled(button, isEnabled) {
    button.reactive = isEnabled;
    button.can_focus = isEnabled;
    button.opacity = isEnabled ? 255 : DISABLED_OPACITY;
}

export class HistoryDialog {
    // providers: [{key, title}] (indicator.js PROVIDERS). providerKey: the one
    // shown first. snapshot: {history, states, enabled} as the indicator last
    // drew them. onClosed(): the dialog is gone.
    constructor({providers, providerKey, snapshot, onClosed}) {
        this._providers = providers;
        this._providerKey = providerKey;
        this._snapshot = snapshot;
        this._monthKey = null;

        this._dialog = new ModalDialog.ModalDialog({styleClass: 'ai-usage-history-dialog'});
        this._dialog.connect('destroy', () => {
            this._dialog = null;
            onClosed();
        });

        const content = new St.BoxLayout({
            style_class: 'ai-usage-history',
            style: `width: ${CONTENT_WIDTH_PX}px;`,
            orientation: Clutter.Orientation.VERTICAL,
        });
        [this._buildHeader(), this._buildMonthRow(), this._buildCards(), this._buildTable()]
            .forEach(child => content.add_child(child));
        const note = new St.Label({text: NOTE_TEXT, style_class: 'ai-usage-dim ai-usage-history-note'});
        note.clutter_text.line_wrap = true;
        note.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        content.add_child(note);
        this._dialog.contentLayout.add_child(content);

        this._dialog.setButtons([{
            label: '닫기',
            action: () => this.close(),
            key: Clutter.KEY_Escape,
            default: true,
        }]);
        this._render();
    }

    _buildHeader() {
        const header = new St.BoxLayout({x_expand: true});
        header.add_child(new St.Label({
            text: '사용·한도 이력',
            style_class: 'ai-usage-history-title',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        }));
        this._tabs = new St.BoxLayout({style_class: 'ai-usage-history-tabs'});
        this._tabButtons = {};
        for (const {key, title} of this._providers) {
            const button = new St.Button({label: title, style_class: 'ai-usage-history-tab', can_focus: true});
            button.connect('clicked', () => {
                this._providerKey = key;
                this._render();
                this._scrollToTop();
            });
            this._tabs.add_child(button);
            this._tabButtons[key] = button;
        }
        header.add_child(this._tabs);
        return header;
    }

    _buildMonthRow() {
        const row = new St.BoxLayout({style_class: 'ai-usage-history-month', x_expand: true});
        this._prev = createNavButton('go-previous-symbolic', () => this._stepMonth(-1));
        this._next = createNavButton('go-next-symbolic', () => this._stepMonth(1));
        this._monthLabel = new St.Label({y_align: Clutter.ActorAlign.CENTER});
        this._recorded = new St.Label({
            style_class: 'ai-usage-dim',
            x_expand: true,
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.CENTER,
        });
        [this._prev, this._monthLabel, this._next, this._recorded].forEach(child => row.add_child(child));
        return row;
    }

    _buildCards() {
        this._cards = new St.BoxLayout({style_class: 'ai-usage-history-cards', x_expand: true});
        const [usedCard, used] = createCard('누적 사용');
        const [averageCard, average] = createCard('일 평균');
        const [limitCard, limit, limitCaption] = createCard('현재 한도');
        const [changesCard, changes] = createCard('한도 증액');
        [usedCard, averageCard, limitCard, changesCard].forEach(card => this._cards.add_child(card));
        this._cardValues = {used, average, limit, limitCaption, changes};
        return this._cards;
    }

    _buildTable() {
        const table = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true});
        table.add_child(createHeaderRow());
        this._body = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true});
        this._scroll = new St.ScrollView({
            style_class: 'ai-usage-history-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            x_expand: true,
        });
        this._scroll.set_child(this._body);
        table.add_child(this._scroll);
        this._empty = new St.Label({text: '이 달에는 기록이 없습니다.', style_class: 'ai-usage-dim ai-usage-history-empty'});
        table.add_child(this._empty);
        return table;
    }

    // A dialog that cannot take the screen (another grab, a locked session)
    // is destroyed at once, so onClosed() runs and the next click can retry.
    open() {
        if (this._dialog && !this._dialog.open())
            this._dialog.destroy();
    }

    close() {
        this._dialog?.close();
    }

    // New data from the indicator (every refresh): redraw what is shown.
    update(snapshot) {
        this._snapshot = snapshot;
        if (this._dialog)
            this._render();
    }

    _stepMonth(step) {
        const months = this._months();
        const index = months.indexOf(this._monthKey) + step;
        if (index < 0 || index >= months.length)
            return;
        this._monthKey = months[index];
        this._render();
        this._scrollToTop();
    }

    _scrollToTop() {
        this._scroll.vadjustment.value = 0;
    }

    _months() {
        return historyMonths(this._snapshot.history, this._providerKey, new Date());
    }

    // Providers worth a tab: enabled ones and any with records.
    _shownProviders() {
        const {history, enabled} = this._snapshot;
        return this._providers.filter(({key}) => enabled.includes(key) || history.providers[key] !== undefined);
    }

    _render() {
        const shown = this._shownProviders();
        if (!shown.some(({key}) => key === this._providerKey) && shown.length > 0)
            this._providerKey = shown[0].key;
        this._tabs.visible = shown.length > 1;
        for (const [key, button] of Object.entries(this._tabButtons)) {
            button.visible = shown.some(provider => provider.key === key);
            button.checked = key === this._providerKey;
        }

        const now = new Date();
        const months = this._months();
        if (!months.includes(this._monthKey))
            this._monthKey = months.at(-1);
        const index = months.indexOf(this._monthKey);
        setEnabled(this._prev, index > 0);
        setEnabled(this._next, index < months.length - 1);
        this._monthLabel.text = monthTitle(this._monthKey);

        const rows = this._rows(now);
        this._renderSummary(rows, this._monthKey === cycleKey(now));
        this._renderTable(rows);
        this._recorded.text = rows.length > 0 ? recordedDaysText(rows) : '';
    }

    _rows(now) {
        const {history, states} = this._snapshot;
        const key = this._monthKey;
        const isCurrent = key === cycleKey(now);
        const today = isCurrent ? monthCycle(now).elapsedDays : null;
        const samples = monthSamples(history, this._providerKey, key, now, states[this._providerKey]?.data ?? null);
        return historyRows(samples, {
            lastDay: today ?? monthLength(key),
            today,
            carriedLimit: previousLimit(history, this._providerKey, key),
        });
    }

    _renderSummary(rows, isCurrent) {
        const summary = historySummary(rows);
        this._cards.visible = summary !== null;
        if (summary === null)
            return;
        const texts = summaryTexts(this._providerKey, summary);
        const values = this._cardValues;
        values.used.text = texts.used;
        values.average.text = texts.dailyAverage;
        values.limit.text = texts.limit;
        values.limitCaption.text = isCurrent ? '현재 한도' : '마지막 한도';
        values.changes.text = texts.changes;
        if (summary.increase.count > 0)
            values.changes.add_style_class_name('ai-usage-history-up');
        else
            values.changes.remove_style_class_name('ai-usage-history-up');
    }

    _renderTable(rows) {
        this._body.destroy_all_children();
        const month = Number(this._monthKey.split('-')[1]);
        rows.forEach(row => this._body.add_child(createRow(this._providerKey, month, row)));
        this._empty.visible = rows.length === 0;
    }
}
