// AI Usage: Claude Enterprise spend and Codex credits in the top bar.
// Lifecycle, 5-minute refresh timer, per-provider state and the daily
// usage/limit history behind the menu's limit trend.
//
// Only enabled providers (GSettings `enabled-providers`) have a client and a
// state: a disabled provider is never fetched, and Codex's app-server child
// process only runs while Codex is enabled. Every successful fetch is stored
// as that day's sample (lib/historyStore.js), for every enabled provider, so
// switching `trend-provider` shows a history that is already there.

import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ClaudeClient} from './lib/claude.js';
import {CodexClient} from './lib/codex.js';
import {ErrorKind, toProviderError} from './lib/errors.js';
import {normalizeDisplayMode} from './lib/format.js';
import {HistoryStore, defaultHistoryPath} from './lib/historyStore.js';
import {UsageIndicator} from './lib/indicator.js';
import {normalizeEnabled, resolveTrendProvider, setProviderEnabled} from './lib/providers.js';

const REFRESH_INTERVAL_SECONDS = 300;
const MSG_UNEXPECTED = '알 수 없는 오류';
const ENABLED_KEY = 'enabled-providers';
const TREND_KEY = 'trend-provider';
const DISPLAY_MODE_KEY = 'display-mode';

const INITIAL_STATE = Object.freeze({data: null, error: null, loading: true});

const CLIENT_FACTORIES = Object.freeze({
    claude: () => new ClaudeClient(),
    codex: () => {
        const client = new CodexClient();
        client.start();
        return client;
    },
});

export default class AiUsageExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._enabled = [];
        this._clients = {};
        this._states = {};
        this._generation = 0;
        this._timerId = 0;
        this._lastRefreshAt = null;
        this._nextRefreshAt = null;
        this._history = new HistoryStore(defaultHistoryPath(), () => this._render());

        this._indicator = new UsageIndicator(this.dir.get_child('icons'), {
            onRefresh: () => this._refresh(),
            onToggle: (key, isOn) => this._setProviderEnabled(key, isOn),
            onSelectTrend: key => this._settings.set_string(TREND_KEY, key),
            onSelectDisplayMode: mode => this._settings.set_string(DISPLAY_MODE_KEY, mode),
        });
        Main.panel.addToStatusArea('ai-usage', this._indicator, 0, 'right');

        this._settingsIds = [
            this._settings.connect(`changed::${ENABLED_KEY}`, () => this._applyEnabled()),
            this._settings.connect(`changed::${TREND_KEY}`, () => this._render()),
            this._settings.connect(`changed::${DISPLAY_MODE_KEY}`, () => this._render()),
        ];
        this._applyEnabled();
    }

    disable() {
        this._settingsIds.forEach(id => this._settings.disconnect(id));
        this._settingsIds = null;
        this._settings = null;

        if (this._timerId)
            GLib.Source.remove(this._timerId);
        this._timerId = 0;
        this._generation += 1; // drop results of in-flight fetches

        Object.values(this._clients).forEach(client => client.destroy());
        this._clients = null;

        this._indicator.destroy();
        this._indicator = null;
        this._states = null;

        this._history.destroy();
        this._history = null;
    }

    // Menu switch → settings; _applyEnabled runs from the change signal.
    _setProviderEnabled(key, isOn) {
        const next = setProviderEnabled(this._enabled, key, isOn);
        if (next.join() === this._enabled.join()) {
            this._render(); // refused (last provider): put the switch back
            return;
        }
        this._settings.set_strv(ENABLED_KEY, next);
    }

    // Start clients for newly enabled providers, destroy the rest.
    _applyEnabled() {
        const enabled = normalizeEnabled(this._settings.get_strv(ENABLED_KEY));
        const added = enabled.filter(key => !this._clients[key]);
        const removed = Object.keys(this._clients).filter(key => !enabled.includes(key));

        removed.forEach(key => this._clients[key].destroy());
        const kept = Object.fromEntries(
            Object.entries(this._clients).filter(([key]) => enabled.includes(key)));
        this._clients = {...kept, ...Object.fromEntries(added.map(key => [key, CLIENT_FACTORIES[key]()]))};
        this._states = Object.fromEntries(enabled.map(key => [key, this._states[key] ?? INITIAL_STATE]));
        this._enabled = enabled;

        if (added.length > 0)
            this._refresh();
        else
            this._render();
    }

    // Fetch every enabled provider now and restart the 5-minute timer.
    _refresh() {
        this._scheduleNext();
        const generation = ++this._generation;
        const fetches = Object.keys(this._clients).map(key => this._fetchProvider(key, generation));
        Promise.allSettled(fetches).then(() => {
            if (generation !== this._generation)
                return;
            this._lastRefreshAt = new Date();
            this._render();
        });
    }

    _scheduleNext() {
        if (this._timerId)
            GLib.Source.remove(this._timerId);
        this._nextRefreshAt = new Date(Date.now() + REFRESH_INTERVAL_SECONDS * 1000);
        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, REFRESH_INTERVAL_SECONDS, () => {
            this._timerId = 0;
            this._refresh();
            return GLib.SOURCE_REMOVE;
        });
        this._render();
    }

    // A result only counts if no newer refresh started and the provider is still enabled.
    _isCurrent(key, generation) {
        return generation === this._generation && this._enabled.includes(key);
    }

    // Providers are independent: one failing never touches the other's state.
    async _fetchProvider(key, generation) {
        this._setState(key, {...this._states[key], loading: true});
        try {
            const data = await this._clients[key].fetch();
            if (!this._isCurrent(key, generation))
                return;
            this._setState(key, {data, error: null, loading: false});
            // The chart draws today from live data, so storing it needs no render.
            this._history.record(key, data)
                .catch(error => console.error(`ai-usage: ${key} history failed: ${error}`));
        } catch (error) {
            const providerError = toProviderError(error, MSG_UNEXPECTED);
            if (providerError !== error)
                console.error(`ai-usage: ${key} fetch failed: ${error}`);
            if (!this._isCurrent(key, generation) || providerError.kind === ErrorKind.CANCELLED)
                return;
            // Keep the last good value; the panel dims it while an error is set.
            this._setState(key, {...this._states[key], error: providerError.message, loading: false});
        }
    }

    _setState(key, state) {
        this._states = {...this._states, [key]: state};
        this._render();
    }

    _render() {
        if (!this._indicator)
            return;
        this._indicator.update({
            states: this._states,
            enabled: this._enabled,
            trendProvider: resolveTrendProvider(this._settings.get_string(TREND_KEY), this._enabled),
            displayMode: normalizeDisplayMode(this._settings.get_string(DISPLAY_MODE_KEY)),
            history: this._history.history,
            lastRefreshAt: this._lastRefreshAt,
            nextRefreshAt: this._nextRefreshAt,
        });
    }
}
