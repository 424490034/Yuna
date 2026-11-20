/**
 * @jest-environment node
 */
/**
 * Eval 域动作测试 — 默认关闭、真实运行、重置、审批与工具访问门禁。
 */

import { callFailure, callOk } from './helpers/rpcTestUtils';

/** 已启用 Eval 的基础设置 */
const ENABLED_SETTINGS = {
  enabled: true,
  language: 'js',
  perCellTimeoutMs: 1_000,
  totalBudgetMs: 5_000,
};

/** 读取运行结果中的输出文本 */
function readOutputText(data: Record<string, unknown>): string {
  /** 运行结果 */
  const result = data.result as { output?: { text?: string } } | undefined;
  return result?.output?.text ?? '';
}

/** 读取运行结果状态 */
function readResultStatus(data: Record<string, unknown>): string {
  /** 运行结果 */
  const result = data.result as { status?: string } | undefined;
  return result?.status ?? '';
}

describe('eval 域动作', () => {
  jest.setTimeout(20_000);

  it('默认关闭时 status 不创建内核且 runtime 为空', async () => {
    /** 状态数据 */
    const data = await callOk('eval', 'status');
    expect(data.domain).toBe('eval');
    expect(data.enabled).toBe(false);
    expect(data.runtime).toBeNull();
  });

  it('默认关闭时 run 返回 disabled', async () => {
    await callFailure('eval', 'run', { code: '1 + 1' }, 'disabled');
  });

  it('尚未创建运行时 reset 返回未创建', async () => {
    /** 重置数据 */
    const data = await callOk('eval', 'reset');
    expect(data.reset).toBe(false);
    expect(data.reason).toBe('not-created');
  });

  it('启用后真实执行 JS 单元格并返回运行时状态', async () => {
    /** 运行数据 */
    const data = await callOk('eval', 'run', {
      settings: ENABLED_SETTINGS,
      code: '1 + 2',
    });
    expect(data.domain).toBe('eval');
    expect(readResultStatus(data)).toBe('ok');
    expect(readOutputText(data)).toBe('3');
    /** 运行时状态 */
    const runtime = data.runtime as { cells: number; enabled: boolean } | undefined;
    expect(runtime?.enabled).toBe(true);
    expect(runtime?.cells).toBe(1);
  });

  it('缺少 code 时返回 invalid-payload', async () => {
    await callFailure('eval', 'run', { settings: ENABLED_SETTINGS }, 'invalid-payload');
  });

  it('代码超过 maxCodeBytes 时返回 invalid-payload', async () => {
    await callFailure(
      'eval',
      'run',
      {
        settings: { ...ENABLED_SETTINGS, maxCodeBytes: 16 },
        code: '12345678901234567890',
      },
      'invalid-payload',
    );
  });

  it('工具策略关闭时不暴露工具且运行时标记为关闭', async () => {
    /** 运行数据 */
    const data = await callOk('eval', 'run', {
      settings: { ...ENABLED_SETTINGS, toolPolicy: { enabled: false } },
      code: 'typeof read',
    });
    expect(readOutputText(data)).toBe('undefined');
    /** 运行时状态 */
    const runtime = data.runtime as { toolEnabled: boolean } | undefined;
    expect(runtime?.toolEnabled).toBe(false);
  });

  it('重置后清空会话状态并保留设置', async () => {
    await callOk('eval', 'run', {
      settings: ENABLED_SETTINGS,
      code: 'var kept = 7; kept',
    });
    /** 重置数据 */
    const reset = await callOk('eval', 'reset', { settings: ENABLED_SETTINGS });
    expect(reset.reset).toBe(true);
    /** 重置后的运行时状态 */
    const runtime = reset.runtime as { cells: number; state: string } | undefined;
    expect(runtime?.cells).toBe(0);
    expect(runtime?.state).toBe('idle');
    /** 重置后的运行数据 */
    const after = await callOk('eval', 'run', {
      settings: ENABLED_SETTINGS,
      code: 'typeof kept',
    });
    expect(readOutputText(after)).toBe('undefined');
  });

  it('审批查询返回空列表且未知审批返回 null', async () => {
    /** 审批列表 */
    const list = await callOk('eval', 'approvals');
    expect(list.pending).toEqual([]);
    /** 批准结果 */
    const approved = await callOk('eval', 'approve', { requestId: 'missing' });
    expect(approved.approval).toBeNull();
    /** 拒绝结果 */
    const denied = await callOk('eval', 'deny', { requestId: 'missing' });
    expect(denied.approval).toBeNull();
  });

  it('非法允许根目录映射为 invalid-payload', async () => {
    await callFailure(
      'eval',
      'run',
      {
        settings: { ...ENABLED_SETTINGS, allowedRoots: ['../escape'] },
        code: '1',
      },
      'invalid-payload',
    );
  });
});
