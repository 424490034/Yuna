import { normalizeEvalSettings } from '../evalSettingsCore';
import {
  EvalSettingsDisabledError,
  buildEvalSessionOptionsFromSettings,
} from '../evalSettingsSessionCore';
import { createEvalSessionFromSettings } from '../evalSessionCore';
import type { EvalSession, EvalSessionCellResult } from '../evalSessionCore';
import type { EvalCellOutput } from '../evalTypes';
import {
  createEvalToolBridgeWorkspace,
  createReadHandler,
} from './helpers/evalToolBridgeTestUtils';
import type { EvalToolBridgeWorkspace } from './helpers/evalToolBridgeTestUtils';

// 断言成功并返回输出
function requireOutput(result: EvalSessionCellResult): EvalCellOutput {
  expect(result.status).toBe('ok');
  if (!result.output) {
    throw new Error(`cell ${result.cellId} 缺少输出`);
  }
  return result.output;
}

describe('evalSettings session integration', () => {
  // 测试工作目录
  let workspace: EvalToolBridgeWorkspace;
  // 当前会话
  let session: EvalSession | null = null;

  // 每个用例前创建隔离目录
  beforeEach(() => {
    workspace = createEvalToolBridgeWorkspace();
  });

  // 每个用例后释放会话并清理目录
  afterEach(() => {
    session?.dispose();
    session = null;
    workspace.cleanup();
  });

  it('设置默认关闭时拒绝创建会话', async () => {
    // 默认设置
    const settings = normalizeEvalSettings();

    await expect(
      createEvalSessionFromSettings({ settings }),
    ).rejects.toBeInstanceOf(EvalSettingsDisabledError);
  });

  it('将透传白名单注入 Python 会话选项', () => {
    // 启用 Python 并配置透传白名单的设置
    const settings = normalizeEvalSettings({
      enabled: true,
      language: 'python',
      envPassthrough: { names: ['ST_AGENT'], prefixes: ['ATRIUM_'] },
    });

    // 构建出的会话选项
    const options = buildEvalSessionOptionsFromSettings({ settings });

    expect(options.python?.envPassthrough).toEqual({
      names: ['ST_AGENT'],
      prefixes: ['ATRIUM_'],
    });
  });

  it('从已解析设置创建会话并应用资源限制', async () => {
    // 显式启用的设置
    const settings = normalizeEvalSettings({
      enabled: true,
      language: 'js',
      perCellTimeoutMs: 1000,
      totalBudgetMs: 5000,
      memoryLimitBytes: 16 * 1024 * 1024,
      maxCells: 5,
    });
    session = await createEvalSessionFromSettings({ settings });

    expect(session.language).toBe('js');
    expect(requireOutput(await session.runCell({ code: '1 + 1' })).text).toBe('2');
    const report = session.resourceReport();
    expect(report.maxCells).toBe(5);
    expect(report.memoryLimitBytes).toBe(16 * 1024 * 1024);
    expect(report.totalBudgetMs).toBe(5000);
  });

  it('工具在设置未显式启用时保持关闭', async () => {
    // 仅启用会话、不启用工具的设置
    const settings = normalizeEvalSettings({
      enabled: true,
      language: 'js',
      perCellTimeoutMs: 1000,
    });
    session = await createEvalSessionFromSettings({
      settings,
      baseDir: workspace.root,
      registry: { read: { operation: 'read', run: createReadHandler(workspace.root) } },
    });

    const result = await session.runCell({
      code: "let code; try { await tool('read', { path: 'note.txt' }) } catch (error) { code = error.code } code",
    });

    expect(requireOutput(result).text).toBe('disabled');
    expect(session.audit()).toHaveLength(1);
    expect(session.audit()[0].decision).toBe('disabled');
  });

  it('显式启用工具后按允许根目录执行', async () => {
    // 启用只读工具的策略设置
    const settings = normalizeEvalSettings({
      enabled: true,
      language: 'js',
      perCellTimeoutMs: 1000,
      allowedRoots: [workspace.root],
      toolPolicy: {
        enabled: true,
        allowedTools: ['read'],
        requireApproval: false,
        readOnly: true,
      },
    });
    session = await createEvalSessionFromSettings({
      settings,
      baseDir: workspace.root,
      registry: { read: { operation: 'read', run: createReadHandler(workspace.root) } },
    });

    const result = await session.runCell({ code: "await read('note.txt')" });

    expect(requireOutput(result).text).toBe('hello-bridge');
    expect(session.audit()[0]).toMatchObject({ tool: 'read', outcome: 'success' });
  });

  it('单元格数量上限来自设置', async () => {
    // 仅允许一个单元格的设置
    const settings = normalizeEvalSettings({
      enabled: true,
      language: 'js',
      perCellTimeoutMs: 1000,
      maxCells: 1,
    });
    session = await createEvalSessionFromSettings({ settings });

    expect(requireOutput(await session.runCell({ code: '1 + 1' })).text).toBe('2');
    const blocked = await session.runCell({ code: '2 + 2' });

    expect(blocked.status).toBe('error');
    expect(blocked.resourceError?.code).toBe('max-cells-exceeded');
    expect(session.resourceReport().maxCells).toBe(1);
  });

  it('代码字节上限来自设置', async () => {
    // 仅允许十六字节代码的设置
    const settings = normalizeEvalSettings({
      enabled: true,
      language: 'js',
      perCellTimeoutMs: 1000,
      maxCodeBytes: 16,
    });
    session = await createEvalSessionFromSettings({ settings });

    const blocked = await session.runCell({ code: 'const value = 123456;' });

    expect(blocked.status).toBe('error');
    expect(blocked.resourceError?.code).toBe('code-too-large');
    expect(blocked.resourceError?.limit).toBe(16);
  });
});
