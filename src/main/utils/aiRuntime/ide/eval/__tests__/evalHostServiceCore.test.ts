import { normalizeEvalSettings } from '../evalSettingsCore';
import { EvalSettingsDisabledError } from '../evalSettingsSessionCore';
import { createEvalHostService } from '../evalHostServiceCore';
import type { EvalHostService } from '../evalHostServiceTypes';
import { createEvalToolBridgeWorkspace, createReadHandler } from './helpers/evalToolBridgeTestUtils';
import type { EvalToolBridgeWorkspace } from './helpers/evalToolBridgeTestUtils';
import { requireHostOutput } from './helpers/evalHostServiceTestUtils';

describe('evalHostServiceCore', () => {
  jest.setTimeout(20000);

  // 测试工作目录
  let workspace: EvalToolBridgeWorkspace;
  // 当前宿主服务
  let service: EvalHostService | null = null;

  // 每个用例前创建隔离目录
  beforeEach(() => {
    workspace = createEvalToolBridgeWorkspace();
  });

  // 每个用例后释放服务并清理目录
  afterEach(() => {
    service?.dispose();
    service = null;
    workspace.cleanup();
  });

  it('从已启用设置创建服务并运行 JS 单元格', async () => {
    // 已启用的 JS 设置
    const settings = normalizeEvalSettings({
      enabled: true,
      language: 'js',
      perCellTimeoutMs: 1000,
      totalBudgetMs: 5000,
    });
    service = createEvalHostService({ settings, baseDir: workspace.root });

    expect(service.settings.language).toBe('js');
    expect(service.status().state).toBe('idle');
    const result = await service.run({ code: '1 + 2' });

    expect(requireHostOutput(result).text).toBe('3');
    expect(result.language).toBe('js');
    expect(service.status()).toMatchObject({
      state: 'ready',
      sessionStatus: 'ready',
      language: 'js',
      cells: 1,
    });
  });

  it('空闲超时中止运行并释放运行槽位', async () => {
    // 启用且空闲阈值较短的设置
    const settings = normalizeEvalSettings({
      enabled: true,
      language: 'js',
      perCellTimeoutMs: 5000,
      totalBudgetMs: 30000,
      idleTimeoutMs: 200,
    });
    service = createEvalHostService({ settings, baseDir: workspace.root });

    const blocked = await service.run({ code: 'await new Promise(() => {})' });

    expect(blocked.status).toBe('timeout');
    expect(blocked.stopReason).toBe('idle-timeout');
    expect(blocked.error?.name).toBe('EvalIdleTimeoutError');
    expect(service.status()).toMatchObject({ state: 'ready', idleTimeoutMs: 200 });
    expect(requireHostOutput(await service.run({ code: '1 + 1' })).text).toBe('2');
  });

  it('默认关闭时拒绝创建宿主服务', () => {
    // 默认关闭的设置
    const settings = normalizeEvalSettings();

    expect(() => createEvalHostService({ settings })).toThrow(EvalSettingsDisabledError);
  });

  it('未启用工具时拒绝工具访问并记录审计', async () => {
    // 仅启用 Eval 的设置，工具保持默认关闭
    const settings = normalizeEvalSettings({
      enabled: true,
      language: 'js',
      perCellTimeoutMs: 1000,
    });
    service = createEvalHostService({
      settings,
      baseDir: workspace.root,
      registry: { read: { operation: 'read', run: createReadHandler(workspace.root) } },
    });

    const result = await service.run({
      code: "let code; try { await read('note.txt') } catch (error) { code = error.code } code",
    });

    expect(requireHostOutput(result).text).toBe('disabled');
    expect(service.status().toolEnabled).toBe(false);
    expect(service.audit()).toHaveLength(1);
    expect(service.audit()[0]).toMatchObject({ tool: 'read', decision: 'disabled' });
  });

  it('重置后清空会话状态并保留设置', async () => {
    // 已启用的 JS 设置
    const settings = normalizeEvalSettings({
      enabled: true,
      language: 'js',
      perCellTimeoutMs: 1000,
    });
    service = createEvalHostService({ settings, baseDir: workspace.root });

    expect(requireHostOutput(await service.run({ code: 'var kept = 7; kept' })).text).toBe('7');
    service.reset();

    expect(service.status()).toMatchObject({ state: 'idle', sessionStatus: 'idle', cells: 0 });
    expect(service.audit()).toHaveLength(0);
    expect(requireHostOutput(await service.run({ code: 'typeof kept' })).text).toBe('undefined');
  });

  it('释放后拒绝继续运行并暴露销毁状态', async () => {
    // 已启用的 JS 设置
    const settings = normalizeEvalSettings({
      enabled: true,
      language: 'js',
      perCellTimeoutMs: 1000,
    });
    service = createEvalHostService({ settings, baseDir: workspace.root });

    expect(requireHostOutput(await service.run({ code: '1 + 1' })).text).toBe('2');
    service.dispose();

    expect(service.status()).toMatchObject({ state: 'disposed', sessionStatus: 'disposed' });
    await expect(service.run({ code: '2 + 2' })).rejects.toThrow('Eval 宿主服务已释放');
    expect(service.approve('missing')).toBeNull();
    expect(service.pendingApprovals()).toHaveLength(0);
    expect(service.audit()).toHaveLength(0);
  });
});
