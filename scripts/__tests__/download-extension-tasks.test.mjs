import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../resources/download-extension',
);

/**
 * Load extension scripts in a VM context
 * @param {string[]} files Script files
 * @param {object} overrides Context overrides
 * @returns {object} VM context
 */
function load(files, overrides = {}) {
  const context = {
    console,
    URL,
    URLSearchParams,
    AbortSignal,
    setTimeout,
    clearTimeout,
    ...overrides,
  };
  context.globalThis = context;
  vm.createContext(context);
  for (const file of files) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    vm.runInContext(source, context, { filename: file });
  }
  return context;
}

/**
 * Build a bridge API client with a recording fetch
 * @returns {{ api: object, calls: object[] }}
 */
function createBridgeApi() {
  const calls = [];
  const context = load(
    [
      'shared/constants.js',
      'shared/url-policy.js',
      'shared/bridge-api.js',
    ],
    {
      fetch: async (url, options) => {
        calls.push({ url, options });
        return {
          ok: true,
          status: 200,
          json: async () => ({ tasks: [{ id: 'task-1' }] }),
        };
      },
    },
  );
  return { api: context.YunaBridgeApi, calls };
}

test('local bridge task helpers use authenticated endpoints', async () => {
  const { api, calls } = createBridgeApi();
  const config = { token: 'token-1', bridgePort: 17832 };

  const listed = await api.listTasks(config, { status: 'all' });
  assert.deepEqual(listed.tasks, [{ id: 'task-1' }]);

  await api.pauseTask(config, 'aaa1');
  await api.resumeTask(config, 'bbb2');
  await api.removeTask(config, 'ccc3');

  assert.equal(calls.length, 4);
  assert.equal(calls[0].url, 'http://127.0.0.1:17832/tasks/list');
  assert.equal(calls[1].url, 'http://127.0.0.1:17832/tasks/pause');
  assert.equal(calls[2].url, 'http://127.0.0.1:17832/tasks/resume');
  assert.equal(calls[3].url, 'http://127.0.0.1:17832/tasks/remove');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer token-1');
  assert.deepEqual(JSON.parse(calls[0].options.body), { status: 'all' });
  assert.deepEqual(JSON.parse(calls[1].options.body), { taskId: 'aaa1' });
  assert.deepEqual(JSON.parse(calls[2].options.body), { taskId: 'bbb2' });
  assert.deepEqual(JSON.parse(calls[3].options.body), { taskId: 'ccc3' });
});

test('local bridge task helpers reject missing pairing', async () => {
  const { api } = createBridgeApi();

  await assert.rejects(
    () => api.listTasks({ token: '', bridgePort: 17832 }, {}),
    /not paired/,
  );
});
