/**
 * @jest-environment node
 */
// info 线上 computer 端到端接线：从 buildIdeToolSet 驱动，真实走本地桌面后端分派
// 仅替换平台后端/输入控制器/剪贴板与显示断言，不直接调用 core

const mockActualSubAgentCore = jest.requireActual('../subAgentCore');
const mockSharedRegistry = mockActualSubAgentCore.createSubAgentRegistry();

jest.mock('../subAgentCore', () => ({
  __esModule: true,
  ...mockActualSubAgentCore,
  createSubAgentRegistry: () => mockSharedRegistry,
}));
jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  dynamicLogCreate: jest.fn(() => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  })),
}));
jest.mock('../../../core/modelFactory', () => ({ createLanguageModel: jest.fn() }));
jest.mock('../providerTokenRefreshService', () => ({
  ensureFreshIdeProviderToken: jest.fn(),
}));
jest.mock('../../../skills/SkillManagerService', () => ({
  getInheritedSkillsForConsumer: jest.fn(async () => []),
}));
jest.mock('../../../mcp/McpClientRuntime', () => ({
  McpClientRuntime: { getAllRuntimeInfos: () => ({}), onStatusChanged: () => () => undefined },
}));
jest.mock('../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: { getAll: jest.fn(async () => []) },
}));
jest.mock('../agentSnapshotService', () => ({
  buildPendingPatchesForThread: jest.fn(() => []),
  captureShellGitState: jest.fn(),
  recordShellWorkspaceSnapshots: jest.fn(),
  registerSnapshotBeforeWrite: jest.fn(),
}));
jest.mock('../usageStatsService', () => ({ recordAgentLineDelta: jest.fn() }));
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: () => null,
  getYunaWindowKindById: () => null,
  resolveYunaWindowHostId: () => 'host-test',
}));
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(),
}));

const mockCapabilitySettings = {
  browserEngine: 'builtin' as 'builtin' | 'external',
  externalBrowserMode: 'auto' as 'auto' | 'dedicated',
  computerEnabled: true,
};
jest.mock('../../settings/capabilitySettingsCore', () => ({
  readCapabilitySettings: () => ({ ...mockCapabilitySettings }),
}));
jest.mock('../ideXdevSettingsCore', () => ({
  readIdeXdevSettings: () => ({ enabled: false, docsMode: 'catalog', inlineDevices: [] }),
  writeIdeXdevEnabled: jest.fn(),
}));

// info worker 仅用于浏览器工具；电脑工具不应再落到 worker
const mockWorkerCalls: unknown[] = [];
jest.mock('../../../../ai/tools/ide/IdeToolWorkerClient', () => ({
  getIdeToolWorkerClient: () => ({
    call: async (input: unknown) => {
      mockWorkerCalls.push(input);
      return { content: [{ type: 'text', text: 'worker-ok' }] };
    },
  }),
}));

// info 显示生命周期不启动真实断言进程
const mockNoteActivity = jest.fn();
const mockEndTurn = jest.fn();
const mockBeginTurn = jest.fn();
jest.mock('../../computer/displayLifecycle', () => ({
  beginComputerDisplayTurn: (...args: unknown[]) => mockBeginTurn(...args),
  endComputerDisplayTurn: (...args: unknown[]) => mockEndTurn(...args),
  noteComputerActivity: (...args: unknown[]) => mockNoteActivity(...args),
  pauseComputerDisplayForDialog: jest.fn(),
  resumeComputerDisplayAfterDialog: jest.fn(),
  getDisplayLifecycle: jest.fn(),
}));

// info 平台后端/输入控制器/剪贴板替换为可观测假实现，其余分派与安全门保持真实
const mockBackend = {
  kind: 'windows' as const,
  platform: 'win32' as const,
  capabilities: jest.fn(),
  listDisplays: jest.fn(),
  listWindows: jest.fn(),
  listApplications: jest.fn(),
  capture: jest.fn(),
  axSnapshot: jest.fn(),
  axQuery: jest.fn(),
  axNode: jest.fn(),
  axChildren: jest.fn(),
  axAttributes: jest.fn(),
  openApplication: jest.fn(),
};
jest.mock('../../computer/backend', () => ({
  ...jest.requireActual('../../computer/backend'),
  createDesktopBackend: () => mockBackend,
}));
const mockController = {
  status: jest.fn(),
  execute: jest.fn(),
  resume: jest.fn(),
  cancel: jest.fn(),
  stop: jest.fn(),
  forceKill: jest.fn(),
  close: jest.fn(),
};
jest.mock('../../computer/input', () => ({
  ...jest.requireActual('../../computer/input'),
  getDesktopInputController: () => mockController,
}));
const mockClipboard = {
  read: jest.fn(),
  write: jest.fn(),
};
jest.mock('../../computer/clipboard', () => ({
  ...jest.requireActual('../../computer/clipboard'),
  createDesktopClipboard: () => mockClipboard,
}));

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { buildIdeToolSet, type IdeInteractionContext } from '../ideChatService';
import { runWithRequestContext } from '../../../core/requestContext';
import type { DesktopWindow } from '../../computer/types';

/** 工作区 */
const WORKSPACE = path.resolve(mkdtempSync(path.join(tmpdir(), 'yuna-computer-e2e-')));
/** 截图路径 */
const SHOT = path.join(WORKSPACE, 'shot.png');

/** 目标窗口 */
const WINDOW: DesktopWindow = {
  id: '9001',
  handle: 9001,
  displayId: 'D1',
  title: '记事本',
  className: 'Notepad',
  processId: 3301,
  processName: 'notepad.exe',
  processPath: null,
  bounds: { x: 100, y: 120, width: 800, height: 600 },
  minimized: false,
  active: true,
};

/** 构造安全能力结果 */
function capabilities(controlAllowed = true) {
  return {
    backend: 'windows' as const,
    platform: 'win32' as const,
    capturePermission: 'granted' as const,
    windowPermission: 'granted' as const,
    axPermission: 'granted' as const,
    displayCount: 1,
    screenState: {
      sessionId: 1,
      sessionActive: true,
      screenLocked: !controlAllowed,
      secureDesktop: false,
      inputDesktopName: 'Default',
      inputDesktopError: 0,
      foregroundHandle: 21,
    },
    controlPolicy: {
      approvalKey: 'computer.control' as const,
      defaultDecision: 'always-ask' as const,
      inputActionsImplemented: true,
      interactiveSession: true,
      controlAllowed,
      refusalReason: controlAllowed ? null : '屏幕已锁定',
    },
    hints: [],
    probedAt: new Date().toISOString(),
  };
}

/** 构造交互上下文 */
function interaction(): IdeInteractionContext {
  return {
    yunaWinId: 'win-e2e',
    threadId: 'thread-cu-e2e',
    signal: new AbortController().signal,
    confirmWrites: false,
    mistakeLimitEnabled: false,
    mistakeThreshold: 3,
    safety: {
      confirmWrites: false,
      mistakeLimitEnabled: false,
      mistakeThreshold: 3,
      shellPermissionMode: 'always',
      skipSafeShellCommandsConfirm: false,
      shouldAvoidPermissionPrompts: false,
      toolPermissionRules: [{ behavior: 'allow', toolName: 'computer' }],
    },
  };
}

/** 构建工具集 */
async function build(interactionOverride?: IdeInteractionContext) {
  return (await buildIdeToolSet(
    WORKSPACE,
    'thread-cu-e2e',
    interactionOverride ?? interaction(),
  )) as Record<string, unknown>;
}

/** 读取文本块 */
function textOf(result: { value?: Array<{ type: string; text?: string }> }): string {
  return (result.value ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('\n');
}

beforeAll(() => {
  writeFileSync(SHOT, Buffer.from([1, 2, 3]));
});

afterAll(() => {
  rmSync(WORKSPACE, { recursive: true, force: true });
});

beforeEach(() => {
  jest.clearAllMocks();
  mockWorkerCalls.length = 0;
  mockBackend.capabilities.mockResolvedValue(capabilities());
  mockBackend.listDisplays.mockResolvedValue([
    {
      id: 'D1',
      index: 0,
      label: '主显示器',
      primary: true,
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
      scaleFactor: 1,
    },
  ]);
  mockBackend.listWindows.mockResolvedValue([WINDOW]);
  mockBackend.listApplications.mockResolvedValue([
    { processId: 3301, name: 'notepad.exe', windowIds: ['9001'], titles: ['记事本'] },
  ]);
  mockBackend.capture.mockResolvedValue({
    displayId: 'D1',
    path: SHOT,
    width: 800,
    height: 600,
    coordinateWidth: 1920,
    coordinateHeight: 1080,
    region: { x: 100, y: 120, width: 800, height: 600 },
    screenState: capabilities().screenState,
    notice: null,
  });
  mockBackend.axSnapshot.mockResolvedValue({
    windowId: '9001',
    windowTitle: '记事本',
    nodes: [
      {
        ref: 'n1',
        windowId: '9001',
        role: 'edit',
        nativeRole: 'Edit',
        name: '文本编辑器',
        automationId: '15',
        className: 'Edit',
        value: null,
        bounds: { x: 110, y: 140, width: 700, height: 500 },
        enabled: true,
        offscreen: false,
        childCount: 0,
        depth: 1,
      },
    ],
    text: 'edit "文本编辑器" [ref=n1]',
    truncated: false,
  });
  mockBackend.axQuery.mockResolvedValue({
    windowId: '9001',
    windowTitle: '记事本',
    nodes: [],
    text: '',
    truncated: false,
  });
  mockBackend.axNode.mockResolvedValue({
    ref: 'n1',
    windowId: '9001',
    role: 'edit',
    nativeRole: 'Edit',
    name: '文本编辑器',
    automationId: '15',
    className: 'Edit',
    value: null,
    bounds: { x: 110, y: 140, width: 700, height: 500 },
    enabled: true,
    offscreen: false,
    childCount: 0,
    depth: 1,
  });
  mockBackend.axChildren.mockResolvedValue([]);
  mockBackend.axAttributes.mockResolvedValue([['AutomationId', '15']]);
  mockBackend.openApplication.mockResolvedValue({
    launched: true,
    backend: 'windows',
    command: 'Start-Process',
    processId: 4301,
    note: null,
  });
  mockController.status.mockReturnValue({
    state: 'ready',
    escapeStopped: false,
    restarts: 0,
    pid: 5151,
  });
  mockController.execute.mockImplementation(async (request: { action: { kind: string; text?: string } }) => ({
    kind: request.action.kind,
    redacted: request.action.kind === 'type',
    characters: request.action.kind === 'type' ? (request.action.text?.length ?? 0) : 0,
    x: 100,
    y: 100,
  }));
  mockController.resume.mockResolvedValue(undefined);
  mockController.close.mockResolvedValue(undefined);
  mockController.stop.mockResolvedValue(undefined);
  mockClipboard.read.mockResolvedValue({ text: 'clip', truncated: false, length: 4 });
  mockClipboard.write.mockImplementation(async (text: string) => ({ characters: text.length }));
});

describe('线上 computer 端到端（buildIdeToolSet 驱动）', () => {
  it('打开应用→读窗口→AX→点击→输入→截图→剪贴板→关闭', async () => {
    const set = await build();
    const tool = set['computer'] as {
      execute: (input: unknown) => Promise<{ value: Array<{ type: string; text?: string }> }>;
    };

    await tool.execute({ action: 'capabilities' });
    expect(mockBackend.capabilities).toHaveBeenCalled();
    expect(mockWorkerCalls).toHaveLength(0);

    await tool.execute({
      action: 'call',
      chain: [{ method: 'apps.open', args: ['notepad.exe'] }],
    });
    expect(mockBackend.openApplication).toHaveBeenCalledWith({ target: 'notepad.exe' });

    await tool.execute({ action: 'call', chain: [{ method: 'windows', args: [] }] });
    expect(mockBackend.listWindows).toHaveBeenCalled();

    const ax = await tool.execute({
      action: 'call',
      chain: [
        { method: 'window', args: ['9001'] },
        { method: 'ax', args: [] },
      ],
    });
    expect(textOf(ax)).toContain('[ref=n1]');

    await tool.execute({
      action: 'call',
      chain: [
        { method: 'window', args: ['9001'] },
        { method: 'click', args: [10, 20] },
      ],
    });
    expect(mockController.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        action: expect.objectContaining({ kind: 'click', x: 110, y: 140 }),
      }),
    );

    const typed = await tool.execute({
      action: 'call',
      chain: [{ method: 'type', args: ['机密文本'] }],
    });
    expect(textOf(typed)).not.toContain('机密文本');
    expect(textOf(typed)).toContain('"characters": 4');

    const shot = await tool.execute({
      action: 'call',
      chain: [
        { method: 'window', args: ['9001'] },
        { method: 'screenshot', args: [] },
      ],
    });
    expect(shot.value.some((block) => block.type === 'file-data')).toBe(true);

    const written = await tool.execute({
      action: 'call',
      chain: [{ method: 'clipboard.write', args: ['私有内容'] }],
    });
    expect(mockClipboard.write).toHaveBeenCalledWith('私有内容');
    expect(textOf(written)).not.toContain('私有内容');
    expect(textOf(written)).toContain('"characters": 4');

    await tool.execute({ action: 'close' });
    expect(mockController.close).toHaveBeenCalled();
    expect(mockEndTurn).toHaveBeenCalledWith('thread-cu-e2e');
    // info 除能力探测与关闭外的动作执行前后都登记显示活动
    expect(mockNoteActivity).toHaveBeenCalled();
  });

  it('只读请求上下文拒绝控制，但允许能力探测', async () => {
    const set = await build();
    const tool = set['computer'] as {
      execute: (input: unknown) => Promise<{ value: Array<{ type: string; text?: string }> }>;
    };
    await runWithRequestContext({ readOnly: true }, async () => {
      const caps = await tool.execute({ action: 'capabilities' });
      expect(textOf(caps)).toContain('"backend"');
      const control = await tool.execute({
        action: 'call',
        chain: [{ method: 'click', args: [1, 2] }],
      });
      expect(textOf(control)).toContain('error:');
      expect(textOf(control)).toContain('只读');
    });
    expect(mockController.execute).not.toHaveBeenCalled();
  });

  it('无头请求上下文只允许能力探测与关闭会话', async () => {
    const set = await build();
    const tool = set['computer'] as {
      execute: (input: unknown) => Promise<{ value: Array<{ type: string; text?: string }> }>;
    };
    await runWithRequestContext({ headless: true }, async () => {
      const caps = await tool.execute({ action: 'capabilities' });
      expect(textOf(caps)).toContain('"backend"');
      const control = await tool.execute({
        action: 'call',
        chain: [{ method: 'type', args: ['x'] }],
      });
      expect(textOf(control)).toContain('无头会话');
      // info close 只释放会话，无头渠道与渠道门一致放行
      const closed = await tool.execute({ action: 'close' });
      expect(textOf(closed)).toContain('"closed": true');
    });
    expect(mockController.execute).not.toHaveBeenCalled();
    expect(mockController.close).toHaveBeenCalled();
    expect(mockEndTurn).toHaveBeenCalled();
  });

  it('锁屏/安全桌面拒绝打开应用且不执行', async () => {
    mockBackend.capabilities.mockResolvedValue(capabilities(false));
    const set = await build();
    const tool = set['computer'] as {
      execute: (input: unknown) => Promise<{ value: Array<{ type: string; text?: string }> }>;
    };
    const result = await tool.execute({
      action: 'call',
      chain: [{ method: 'apps.open', args: ['notepad.exe'] }],
    });
    expect(textOf(result)).toContain('error:');
    expect(textOf(result)).toContain('屏幕已锁定');
    expect(mockBackend.openApplication).not.toHaveBeenCalled();
  });
});
