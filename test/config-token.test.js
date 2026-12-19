const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

test('config.example.js attaches its token store to window.CONFIG', () => {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, 'config.example.js'), 'utf8'), context);
  assert.equal(typeof context.window.CONFIG, 'object');
  assert.equal(context.window.CONFIG.GITHUB_TOKEN, '');
});

function loadEnvLoader({ hasConfig = false, envToken = null } = {}) {
  const sandbox = {
    console: { log() {} },
    location: { hostname: 'localhost', protocol: 'http:' },
    window: {},
    document: {
      createElement: () => ({}),
      head: {
        appendChild(script) {
          if (hasConfig) sandbox.window.CONFIG = { GITHUB_TOKEN: 'config-token' };
          script.onload();
        }
      }
    },
    fetch: async (url, options = {}) => {
      if (url === 'config.js') return { ok: hasConfig, status: hasConfig ? 200 : 404 };
      if (url === '.env') {
        return {
          ok: Boolean(envToken),
          text: async () => (envToken ? `GITHUB_TOKEN=${envToken}\n` : '')
        };
      }
      throw new Error(`unexpected fetch: ${url}`);
    },
    setTimeout
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'env-loader.js'), 'utf8'), sandbox);
  return sandbox;
}

test('env-loader: a local config.js supplies the token when .env is absent', async () => {
  const sandbox = loadEnvLoader({ hasConfig: true, envToken: null });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(sandbox.window.CONFIG.GITHUB_TOKEN, 'config-token');
});

test('env-loader: .env overrides a local config.js token', async () => {
  const sandbox = loadEnvLoader({ hasConfig: true, envToken: 'env-token' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(sandbox.window.CONFIG.GITHUB_TOKEN, 'env-token');
});

test('env-loader: .env supplies a token when config.js is absent', async () => {
  const sandbox = loadEnvLoader({ hasConfig: false, envToken: 'env-token' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(sandbox.window.CONFIG.GITHUB_TOKEN, 'env-token');
});
