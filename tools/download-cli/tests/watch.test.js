import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStatsPayload,
  runWatch,
} from '../src/commands/watch.js';
import { ROUTES } from '../src/constants.js';
import { CliError, ExitCode } from '../src/errors.js';
import { formatNdjson } from '../src/format.js';

// 构造测试任务
function makeTask(overrides = {}) {
  return {
    gid: 'g1',
    status: 'active',
    totalLength: '100',
    completedLength: '25',
    downloadSpeed: '1024',
    uploadSpeed: '0',
    bittorrent: { info: { name: 'a.bin' } },
    ...overrides,
  };
}

test('buildStatsPayload 生成稳定的统计结构', () => {
  const payload = buildStatsPayload(
    [makeTask()],
    new Date('2026-01-01T00:00:00.000Z'),
  );

  assert.deepEqual(payload, {
    type: 'stats',
    ts: '2026-01-01T00:00:00.000Z',
    count: 1,
    tasks: [
      {
        gid: 'g1',
        status: 'active',
        progress: 25,
        totalLength: 100,
        completedLength: 25,
        downloadSpeed: 1024,
        uploadSpeed: 0,
        name: 'a.bin',
      },
    ],
  });
});

test('formatNdjson 每行都是合法 JSON', () => {
  const payload = buildStatsPayload([makeTask()], new Date('2026-01-01T00:00:00.000Z'));
  const line = formatNdjson(payload);

  assert.ok(line.endsWith('\n'));
  assert.deepEqual(JSON.parse(line.trim()), payload);
});

test('runWatch --once 输出一行 NDJSON', async () => {
  const lines = [];
  const client = {
    async post(route) {
      if (route === ROUTES.activeList) {
        return [makeTask()];
      }
      return [];
    },
  };

  const code = await runWatch({
    client,
    options: { stats: true, once: true },
    write: (text) => lines.push(text),
    now: () => new Date('2026-01-01T00:00:00.000Z'),
  });

  assert.equal(code, 0);
  assert.equal(lines.length, 1);
  const payload = JSON.parse(lines[0].trim());
  assert.equal(payload.type, 'stats');
  assert.equal(payload.count, 1);
  assert.equal(payload.tasks[0].gid, 'g1');
});

test('runWatch 缺少 --stats 时返回用法错误', async () => {
  await assert.rejects(
    () =>
      runWatch({
        client: { post: async () => [] },
        options: {},
        write: () => {},
      }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, ExitCode.USAGE);
      assert.match(error.message, /--stats/);
      return true;
    },
  );
});

test('runWatch 可通过中止信号退出', async () => {
  const controller = new AbortController();
  const lines = [];
  const client = {
    async post(route) {
      if (route === ROUTES.activeList) {
        return [makeTask()];
      }
      return [];
    },
  };

  const run = runWatch({
    client,
    options: { stats: true, interval: 100 },
    write: (text) => {
      lines.push(text);
      controller.abort();
    },
    signal: controller.signal,
  });

  const code = await run;
  assert.equal(code, 0);
  assert.equal(lines.length, 1);
});
