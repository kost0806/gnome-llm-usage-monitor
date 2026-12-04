// Daily usage/limit history on disk (history.js has the shape and the rules):
//   $XDG_STATE_HOME/ai-usage/history.json   (usually ~/.local/state/ai-usage/)
// Loaded once; rewritten (atomically) after a fetch changes today's sample.
// destroy() stops the load but lets a started write finish: it is a small
// local file, and the next store (the extension is re-enabled after every
// screen unlock) reads it back.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {emptyHistory, parseHistory, recordSample} from './history.js';

Gio._promisify(Gio.File.prototype, 'load_contents_async');
Gio._promisify(Gio.File.prototype, 'replace_contents_bytes_async', 'replace_contents_finish');

const DIR_MODE = 0o700;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function defaultHistoryPath() {
    return GLib.build_filenamev([GLib.get_user_state_dir(), 'ai-usage', 'history.json']);
}

export class HistoryStore {
    // onLoaded(): the file has been read (or found missing); render again.
    constructor(path, onLoaded) {
        this._file = Gio.File.new_for_path(path);
        this._history = emptyHistory();
        this._destroyed = false;
        this._loadCancellable = new Gio.Cancellable();
        this._writes = Promise.resolve();
        this._loaded = this._load().then(() => {
            if (!this._destroyed)
                onLoaded();
        });
    }

    get history() {
        return this._history;
    }

    async _load() {
        try {
            const [contents] = await this._file.load_contents_async(this._loadCancellable);
            this._history = parseHistory(JSON.parse(decoder.decode(contents)));
        } catch (error) {
            if (!error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND) &&
                !error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                console.warn(`ai-usage: ignoring unreadable history ${this._file.get_path()}: ${error}`);
        }
    }

    // Store `usage` as today's sample for `provider`. Waits for the load first,
    // so an early fetch never overwrites the file with an empty history.
    // → whether the history changed.
    async record(provider, usage, date = new Date()) {
        await this._loaded;
        if (this._destroyed)
            return false;
        const next = recordSample(this._history, provider, date, usage);
        if (next === this._history)
            return false;
        this._history = next;
        // One write at a time, each with the history as it is when it starts.
        this._writes = this._writes.then(() => this._save());
        return true;
    }

    async _save() {
        try {
            GLib.mkdir_with_parents(this._file.get_parent().get_path(), DIR_MODE);
            const bytes = new GLib.Bytes(encoder.encode(JSON.stringify(this._history)));
            await this._file.replace_contents_bytes_async(
                bytes, null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        } catch (error) {
            console.error(`ai-usage: could not save history ${this._file.get_path()}: ${error}`);
        }
    }

    destroy() {
        this._destroyed = true;
        this._loadCancellable.cancel();
    }
}
