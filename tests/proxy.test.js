import {test} from 'node:test';
import assert from 'node:assert/strict';

import {proxyFromEnvironment} from '../ai-usage@local/lib/proxy.js';

const envOf = vars => name => vars[name] ?? null;

test('proxyFromEnvironment is null without proxy variables', () => {
    assert.equal(proxyFromEnvironment(envOf({})), null);
    assert.equal(proxyFromEnvironment(envOf({https_proxy: '  '})), null);
});

test('proxyFromEnvironment prefers https_proxy, then HTTPS_PROXY, then all_proxy', () => {
    assert.equal(proxyFromEnvironment(envOf({
        https_proxy: 'http://a:3128', HTTPS_PROXY: 'http://b:3128', all_proxy: 'http://c:3128',
    })).uri, 'http://a:3128');
    assert.equal(proxyFromEnvironment(envOf({HTTPS_PROXY: 'http://b:3128', all_proxy: 'http://c:3128'})).uri,
        'http://b:3128');
    assert.equal(proxyFromEnvironment(envOf({all_proxy: 'socks5://c:1080'})).uri, 'socks5://c:1080');
    assert.equal(proxyFromEnvironment(envOf({ALL_PROXY: 'http://d:3128'})).uri, 'http://d:3128');
});

test('proxyFromEnvironment ignores http_proxy, which curl does not use for https', () => {
    assert.equal(proxyFromEnvironment(envOf({http_proxy: 'http://a:3128'})), null);
});

test('proxyFromEnvironment adds http:// to a bare host:port', () => {
    assert.equal(proxyFromEnvironment(envOf({https_proxy: 'proxy.corp:8080'})).uri, 'http://proxy.corp:8080');
});

test('proxyFromEnvironment reads no_proxy as the hosts to reach directly', () => {
    const proxy = proxyFromEnvironment(envOf({
        https_proxy: 'http://a:3128', no_proxy: 'localhost, 127.0.0.1,.corp.example,,10.0.0.0/8',
    }));
    assert.deepEqual(proxy.ignoreHosts, ['localhost', '127.0.0.1', '.corp.example', '10.0.0.0/8']);
    assert.deepEqual(proxyFromEnvironment(envOf({https_proxy: 'http://a:3128', NO_PROXY: 'internal'})).ignoreHosts,
        ['internal']);
    assert.deepEqual(proxyFromEnvironment(envOf({https_proxy: 'http://a:3128'})).ignoreHosts, []);
});

test('proxyFromEnvironment is null when no_proxy is "*"', () => {
    assert.equal(proxyFromEnvironment(envOf({https_proxy: 'http://a:3128', no_proxy: '*'})), null);
});
