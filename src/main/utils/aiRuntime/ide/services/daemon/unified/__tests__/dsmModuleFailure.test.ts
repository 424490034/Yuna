/**
 * @jest-environment node
 */
// dsm 模块端到端：状态/预置脚本、非法动作后单位仍可用、停止后可重建。

import { DISASM_MODULE_KIND } from '../../../../disasm/daemonModule';
import {
  createHarness,
  disposeHarness,
  dsmParams,
  unitByKey,
  waitFor,
  type Harness,
} from './helpers/moduleE2eHarness';

// 单位重建等待需要常规窗口
jest.setTimeout(20_000);

/** 读取单位当前状态 */
function stateOf(harness: Harness, unitId: string): string | undefined {
  return harness.table.list({ op: 'list' }).units.find((unit) => unit.id === unitId)?.state;
}

describe('dsm 模块端到端失败恢复', () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await createHarness();
  });

  afterEach(async () => {
    await disposeHarness(harness);
  });

  // 非法动作只返回错误，不破坏单位；停止后同身份重新打开为新实例
  it('非法动作后单位仍可用并可重建', async () => {
    const params = dsmParams(harness.dir);
    const opened = await harness.table.open(harness.connection, {
      kind: DISASM_MODULE_KIND,
      scope: { kind: 'global' },
      key: 'dsm-rebuild',
      params,
      awaitReady: true,
    });
    expect(opened.unit.state).toBe('ready');

    const status = await harness.table.call(harness.connection, {
      op: 'call',
      module: DISASM_MODULE_KIND,
      method: 'status',
      unit: opened.unit.id,
    });
    expect(status.result).toMatchObject({ backend: null, skipped: true, openCount: 0 });
    const prelude = await harness.table.call(harness.connection, {
      op: 'call',
      module: DISASM_MODULE_KIND,
      method: 'prelude',
      unit: opened.unit.id,
    });
    expect(String((prelude.result as { javascript?: unknown }).javascript)).toContain('scope.dsm');

    await expect(
      harness.table.call(harness.connection, {
        op: 'call',
        module: DISASM_MODULE_KIND,
        method: '不存在的动作',
        unit: opened.unit.id,
      }),
    ).rejects.toThrow('unknown dsm action');
    expect(stateOf(harness, opened.unit.id)).toBe('ready');
    const afterFailure = await harness.table.call(harness.connection, {
      op: 'call',
      module: DISASM_MODULE_KIND,
      method: 'health',
      unit: opened.unit.id,
    });
    expect(afterFailure.result).toMatchObject({ backend: null, skipped: true });

    const logs = await harness.table.logs({
      op: 'logs',
      unit: opened.unit.id,
      lines: 5,
      head: true,
      follow: false,
      timeoutMs: 0,
    });
    expect(logs.text).toContain('open');
    expect(logs.text).not.toContain(harness.dir);

    await harness.table.stop({ op: 'stop', unit: opened.unit.id, timeoutMs: 1_000 });
    await waitFor(() => stateOf(harness, opened.unit.id) === 'exited');
    const rebuilt = await harness.table.open(harness.connection, {
      kind: DISASM_MODULE_KIND,
      scope: { kind: 'global' },
      key: 'dsm-rebuild',
      params,
      awaitReady: true,
    });
    expect(rebuilt.created).toBe(true);
    expect(rebuilt.unit.state).toBe('ready');
    expect(rebuilt.unit.id).not.toBe(opened.unit.id);
    expect(unitByKey(harness, 'dsm-rebuild')?.id).toBe(rebuilt.unit.id);
  });
});
