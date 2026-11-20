/**
 * @jest-environment node
 */
// info 本地电脑工具统一入口：方法链分派、剪贴板脱敏、只读/无 UI/安全门与关闭会话

import type { DesktopBackend } from '../backend';
import type { DesktopInputController } from '../input';
import type { DesktopClipboard } from '../clipboard';
import type {
  DesktopAxNode,
  DesktopCapabilities,
  DesktopDisplay,
  DesktopWindow,
} from '../types';
import { runComputerInvocation, type LocalComputerRuntime } from '../localToolRuntime';

/** 显示器 */
const DISPLAY: DesktopDisplay = {
  id: 'D1',
  index: 0,
  label: '主显示器',
  primary: true,
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1040 },
  scaleFactor: 1,
};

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

/** 可访问性节点 */
const NODE: DesktopAxNode = {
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
};

/** 构造能力结果 */
function capabilities(controlAllowed = true): DesktopCapabilities {
  return {
    backend: 'windows',
    platform: 'win32',
    capturePermission: 'granted',
    windowPermission: 'granted',
    axPermission: 'granted',
    displayCount: 1,
    screenState: {
      sessionId: 1,
      sessionActive: true,
      screenLocked: false,
      secureDesktop: false,
      inputDesktopName: 'Default',
      inputDesktopError: 0,
      foregroundHandle: 21,
    },
    controlPolicy: {
      approvalKey: 'computer.control',
      defaultDecision: 'always-ask',
      inputActionsImplemented: true,
      interactiveSession: true,
      controlAllowed,
      refusalReason: controlAllowed ? null : '屏幕已锁定',
    },
    hints: [],
    probedAt: new Date().toISOString(),
  };
}

/** 构造假后端 */
function makeBackend(): DesktopBackend & {
  capture: jest.Mock;
  openApplication: jest.Mock;
  axSnapshot: jest.Mock;
  axNode: jest.Mock;
  axChildren: jest.Mock;
  axAttributes: jest.Mock;
  axQuery: jest.Mock;
} {
  return {
    kind: 'windows',
    platform: 'win32',
    capabilities: jest.fn(async () => capabilities()),
    listDisplays: jest.fn(async () => [DISPLAY]),
    listWindows: jest.fn(async () => [WINDOW]),
    listApplications: jest.fn(async () => [
      { processId: 3301, name: 'notepad.exe', windowIds: ['9001'], titles: ['记事本'] },
    ]),
    capture: jest.fn(async () => ({
      displayId: 'D1',
      path: 'C:\\cache\\computer\\shot.png',
      width: 800,
      height: 600,
      coordinateWidth: 1920,
      coordinateHeight: 1080,
      region: { x: 100, y: 120, width: 800, height: 600 },
      screenState: capabilities().screenState,
      notice: null,
    })),
    axSnapshot: jest.fn(async () => ({
      windowId: '9001',
      windowTitle: '记事本',
      nodes: [NODE],
      text: 'edit "文本编辑器" [ref=n1]',
      truncated: false,
    })),
    axQuery: jest.fn(async () => ({
      windowId: '9001',
      windowTitle: '记事本',
      nodes: [NODE],
      text: 'edit "文本编辑器" [ref=n1]',
      truncated: false,
    })),
    axNode: jest.fn(async () => NODE),
    axChildren: jest.fn(async () => []),
    axAttributes: jest.fn(async (): Promise<Array<[string, string]>> => [
      ['AutomationId', '15'],
    ]),
    openApplication: jest.fn(async (request: { target: string }) => ({
      launched: true,
      backend: 'windows' as const,
      command: 'Start-Process',
      processId: 4301,
      note: null,
      target: request.target,
    })),
  };
}

/** 构造假控制器 */
function makeController(): DesktopInputController & {
  execute: jest.Mock;
  resume: jest.Mock;
  close: jest.Mock;
  status: jest.Mock;
} {
  return {
    execute: jest.fn(async (request: { action: { kind: string } }) => ({
      kind: request.action.kind,
      redacted: true,
      characters: 5,
    })),
    resume: jest.fn(async () => undefined),
    cancel: jest.fn(async () => undefined),
    stop: jest.fn(async () => undefined),
    forceKill: jest.fn(async () => undefined),
    close: jest.fn(async () => undefined),
    status: jest.fn(() => ({
      state: 'ready',
      escapeStopped: false,
      restarts: 0,
      pid: 5151,
    })),
  } as unknown as DesktopInputController & {
    execute: jest.Mock;
    resume: jest.Mock;
    close: jest.Mock;
    status: jest.Mock;
  };
}

/** 构造假剪贴板 */
function makeClipboard(): DesktopClipboard {
  return {
    read: jest.fn(async () => ({ text: 'clipboard-value', truncated: false, length: 15 })),
    write: jest.fn(async (text: string) => ({ characters: text.length })),
  };
}

/** 构造运行环境 */
function makeRuntime(overrides: Partial<LocalComputerRuntime> = {}): LocalComputerRuntime {
  return {
    backend: makeBackend(),
    controller: makeController(),
    clipboard: makeClipboard(),
    readOnly: false,
    interactiveUi: true,
    ...overrides,
  };
}

/** 读取文本块 */
function textOf(result: { content: Array<{ type: string; text?: string }> }): string {
  return result.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('\n');
}

describe('本地电脑工具统一入口', () => {
  it('能力探测与方法链直接读取本地后端', async () => {
    const runtime = makeRuntime();
    const caps = await runComputerInvocation({ action: 'capabilities' }, runtime);
    expect(textOf(caps)).toContain('"backend": "windows"');

    const displays = await runComputerInvocation(
      { action: 'call', chain: [{ method: 'displays', args: [] }] },
      runtime,
    );
    expect(textOf(displays)).toContain('"id": "D1"');

    const windows = await runComputerInvocation(
      { action: 'call', chain: [{ method: 'windows', args: [{ app: 'notepad' }] }] },
      runtime,
    );
    expect(textOf(windows)).toContain('"title": "记事本"');
  });

  it('窗口句柄链读取 AX 与元素边界', async () => {
    const runtime = makeRuntime();
    const observed = await runComputerInvocation(
      {
        action: 'call',
        chain: [
          { method: 'window', args: ['9001'] },
          { method: 'ax', args: [{ maxDepth: 3 }] },
        ],
      },
      runtime,
    );
    expect(textOf(observed)).toContain('[ref=n1]');
    expect(runtime.backend.axSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ windowId: '9001' }),
    );

    const bounds = await runComputerInvocation(
      {
        action: 'call',
        chain: [
          { method: 'ref', args: ['n1'] },
          { method: 'bounds', args: [] },
        ],
      },
      runtime,
    );
    expect(textOf(bounds)).toContain('"width": 700');
  });

  it('窗口相对点击换算为屏幕坐标，文本结果只返回字符数', async () => {
    const runtime = makeRuntime();
    await runComputerInvocation(
      {
        action: 'call',
        chain: [
          { method: 'window', args: ['9001'] },
          { method: 'click', args: [10, 20] },
        ],
      },
      runtime,
    );
    expect(runtime.controller.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        action: expect.objectContaining({ kind: 'click', x: 110, y: 140 }),
      }),
    );

    const typed = await runComputerInvocation(
      { action: 'call', chain: [{ method: 'type', args: ['机密文本'] }] },
      runtime,
    );
    expect(textOf(typed)).not.toContain('机密文本');
    expect(textOf(typed)).toContain('"characters": 5');
  });

  it('剪贴板读写可用且写入不回显原文', async () => {
    const runtime = makeRuntime();
    const written = await runComputerInvocation(
      { action: 'call', chain: [{ method: 'clipboard.write', args: ['私有内容'] }] },
      runtime,
    );
    expect(runtime.clipboard.write).toHaveBeenCalledWith('私有内容');
    expect(textOf(written)).not.toContain('私有内容');
    expect(textOf(written)).toContain('"characters": 4');

    const read = await runComputerInvocation(
      { action: 'call', chain: [{ method: 'clipboard.read', args: [] }] },
      runtime,
    );
    expect(textOf(read)).toContain('clipboard-value');
  });

  it('只读、无 UI 与安全桌面拒绝控制动作', async () => {
    const readOnly = await runComputerInvocation(
      { action: 'call', chain: [{ method: 'click', args: [1, 2] }] },
      makeRuntime({ readOnly: true }),
    );
    expect(readOnly.isError).toBe(true);
    expect(textOf(readOnly)).toContain('只读');

    const headless = await runComputerInvocation(
      { action: 'call', chain: [{ method: 'type', args: ['x'] }] },
      makeRuntime({ interactiveUi: false }),
    );
    expect(headless.isError).toBe(true);
    expect(textOf(headless)).toContain('可交互界面');

    const lockedBackend = makeBackend();
    (lockedBackend.capabilities as jest.Mock).mockResolvedValue(capabilities(false));
    const locked = await runComputerInvocation(
      { action: 'call', chain: [{ method: 'apps.open', args: ['notepad.exe'] }] },
      makeRuntime({ backend: lockedBackend }),
    );
    expect(locked.isError).toBe(true);
    expect(textOf(locked)).toContain('屏幕已锁定');
    expect(lockedBackend.openApplication).not.toHaveBeenCalled();
  });

  it('Escape 停止后先确认再恢复，关闭会话停止控制器', async () => {
    const controller = makeController();
    controller.status.mockReturnValue({
      state: 'escape-stopped',
      escapeStopped: true,
      restarts: 0,
      pid: 5151,
    });
    await runComputerInvocation(
      { action: 'call', chain: [{ method: 'move', args: [1, 2] }] },
      makeRuntime({ controller }),
    );
    expect(controller.resume).toHaveBeenCalled();

    await runComputerInvocation({ action: 'close' }, makeRuntime({ controller }));
    expect(controller.close).toHaveBeenCalled();
  });

  it('run 明确拒绝并提示改用方法链', async () => {
    const result = await runComputerInvocation(
      { action: 'run', code: 'return 1', read_only: true },
      makeRuntime(),
    );
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('call');
  });
});
