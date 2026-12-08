// HTTPS proxy from the environment, the way curl and the codex CLI read it.
// Pure functions: no gi:// imports, so they can be unit-tested with plain node
// (see tests/proxy.test.js).
//
// Why: `codex app-server` inherits gnome-shell's environment and goes through
// its HTTPS_PROXY, while a Soup.Session left alone follows GNOME's own proxy
// settings (org.gnome.system.proxy), which can differ, e.g. mode 'auto' with
// a PAC that does not give a working proxy. Using the same variables makes
// the Claude request take the same path as Codex.

// For https:// requests curl reads these, in this order (not http_proxy).
const PROXY_VARS = Object.freeze(['https_proxy', 'HTTPS_PROXY', 'all_proxy', 'ALL_PROXY']);
const NO_PROXY_VARS = Object.freeze(['no_proxy', 'NO_PROXY']);
const NO_PROXY_ALL = '*';

function firstSet(getenv, names) {
    for (const name of names) {
        const value = getenv(name)?.trim();
        if (value)
            return value;
    }
    return null;
}

// getenv(name) → string | null (GLib.getenv in the shell).
// → {uri, ignoreHosts} for Gio.SimpleProxyResolver, or null to keep the
// session's default resolver (GNOME proxy settings).
export function proxyFromEnvironment(getenv) {
    const proxy = firstSet(getenv, PROXY_VARS);
    if (!proxy)
        return null;
    const ignoreHosts = (firstSet(getenv, NO_PROXY_VARS) ?? '')
        .split(',')
        .map(host => host.trim())
        .filter(host => host.length > 0);
    if (ignoreHosts.includes(NO_PROXY_ALL))
        return null;
    return {
        uri: proxy.includes('://') ? proxy : `http://${proxy}`,
        ignoreHosts,
    };
}
