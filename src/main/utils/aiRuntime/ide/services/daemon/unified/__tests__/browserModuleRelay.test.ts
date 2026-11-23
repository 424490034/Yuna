/**
 * @jest-environment node
 */
// browser 模块端到端：宿主启停、状态读取与真实 relay 启动分类。

import fs from 'node:fs';
import path from 'node:path';

import { BROWSER_RELAY_MODULE_KIND } from '../../../../browser/browserRelayDaemonModule';
import {
  browserParams,
  createHarness,
  disposeHarness,
  unitByKey,
  waitFor,
  type Harness,
} from './helpers/moduleE2eHarness';

// relay 启动探测需要常规窗口
jest.setTimeout(20_000);

/** relay 引擎包目录 */
const RELAY_ENGINE_DIR = path.resolve(process.cwd(), 'node_modules', '@oh-my-pi', 'pi-coding-agent');

/** 当前环境是否具备真实 relay 引擎 */
const relayAvailable = fs.existsSync(RELAY_ENGINE_DIR);

/** 真实 relay 用例：引擎缺失时明确跳过 */
const relayIt = relayAvailable ? it : it.skip;

/** 读取单位当前状态 */
function stateOf(harness: Harness, unitId: string): string | undefined {
  return harness.table.list({ op: 'list' }).units.find((unit) => unit.id === unitId)?.state;
}

describe('browser 模块端到端', () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await createHarness();
  });

  afterEach(async () => {
    await disposeHarness(harness);
  });

  // 未 ensure 时 status 为空，停止后宿主资源释放
  it('宿主启停与空状态', async () => {
    const opened = await harness.table.open(harness.connection, {
      kind: BROWSER_RELAY_MODULE_KIND,
      scope: { kind: 'global' },
      key: 'browser-lifecycle',
      params: browserParams(),
      awaitReady: true,
    });
    expect(opened.unit.state).toBe('ready');
    const status = await harness.table.call(harness.connection, {
      op: 'call',
      module: BROWSER_RELAY_MODULE_KIND,
      method: 'status',
      unit: opened.unit.id,
    });
    expect(status.result).toBeNull();
    const logs = await harness.table.logs({
      op: 'logs',
      unit: opened.unit.id,
      lines: 5,
      head: true,
      follow: false,
      timeoutMs: 0,
    });
    expect(logs.text).toContain('open');
    await harness.table.stop({ op: 'stop', unit: opened.unit.id, timeoutMs: 1_000 });
    await waitFor(() => stateOf(harness, opened.unit.id) === 'exited');
    expect(unitByKey(harness, 'browser-lifecycle')?.state).toBe('exited');
  });

  // 真实启动 relay：成功接手或返回明确失败分类，不得伪造成功
  relayIt('真实 relay 启动结果可分类且状态一致', async () => {
    const opened = await harness.table.open(harness.connection, {
      kind: BROWSER_RELAY_MODULE_KIND,
      scope: { kind: 'global' },
      key: 'browser-relay',
      params: { ...browserParams(), connectWaitMs: 2_000 },
      awaitReady: true,
    });
    const ensured = await harness.table.call(harness.connection, {
      op: 'call',
      module: BROWSER_RELAY_MODULE_KIND,
      method: 'ensure',
      unit: opened.unit.id,
    });
    const result = ensured.result as {
      running?: unknown;
      status?: unknown;
      attempts?: unknown;
      error?: unknown;
    };
    expect(typeof result.running).toBe('boolean');
    expect(typeof result.attempts).toBe('number');
    expect([
      'ready',
      'awaiting-extension',
      'version-mismatch',
      'port-conflict',
      'start-error',
    ]).toContain(result.status);
    if (result.running === true) {
      expect(['ready', 'awaiting-extension', 'version-mismatch']).toContain(result.status);
    } else {
      expect(typeof result.error).toBe('string');
    }
    const status = await harness.table.call(harness.connection, {
      op: 'call',
      module: BROWSER_RELAY_MODULE_KIND,
      method: 'status',
      unit: opened.unit.id,
    });
    expect(status.result).toEqual(ensured.result);
    await harness.table.stop({ op: 'stop', unit: opened.unit.id, timeoutMs: 5_000 });
    await waitFor(() => stateOf(harness, opened.unit.id) === 'exited');
  });
});
