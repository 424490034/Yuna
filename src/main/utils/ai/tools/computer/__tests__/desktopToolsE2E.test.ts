/**
 * @jest-environment node
 */
// info 桌面工具端到端用例：只读动作、打开应用审批门、关闭会话与显示释放接线

import { runWithRequestContext } from '../../../../aiRuntime/core/requestContext';

/** 假只读后端 */
const mockBackend = {
  kind: 'windows' as const,
  platform: 'win32' as const,
  capabilities: jest.fn(async () => ({ backend: 'windows', hints: [] })),
  listDisplays: jest.fn(async () => [{ id: 'D1', index: 0 }]),
  listWindows: jest.fn(async () => [{ id: '9001', title: '便签', bounds: { x: 0, y: 0, width: 200, height: 100 } }]),
  listApplications: jest.fn(async () => [{ processId: 1, name: 'notepad.exe', windowIds: ['9001'], titles: [] }]),
  capture: jest.fn(async () => ({ displayId: 'D1', path: 'C:\\cache\\computer\\shot.png', width: 200, height: 100 })),
  axSnapshot: jest.fn(async () => ({ windowId: '9001', nodes: [], text: '', truncated: false })),
  axQuery: jest.fn(async () => ({ windowId: '9001', nodes: [], text: '', truncated: false })),
  axNode: jest.fn(async () => ({ ref: 'n1' })),
  axChildren: jest.fn(async () => []),
  axAttributes: jest.fn(async () => []),
  openApplication: jest.fn(async (request: { target: string }) => ({
    launched: true,
    backend: 'windows',
    command: 'Start-Process',
    processId: 4301,
    note: null,
    target: request.target,
  })),
};

/** 假输入控制器 */
const mockController = {
  status: jest.fn(() => ({ state: 'idle', escapeStopped: false, restarts: 0 })),
  execute: jest.fn(async () => ({ kind: 'click', characters: 0 })),
  resume: jest.fn(async () => undefined),
  cancel: jest.fn(async () => undefined),
  stop: jest.fn(async () => undefined),
  forceKill: jest.fn(async () => undefined),
  close: jest.fn(async () => undefined),
};

/** 显示活动与释放记录 */
const mockDisplay = {
  note: jest.fn(),
  end: jest.fn(),
};

jest.mock('../../../../aiRuntime/ide/computer', () => {
  const actual = jest.requireActual('../../../../aiRuntime/ide/computer');
  return {
    ...actual,
    createDesktopBackend: jest.fn(() => mockBackend),
    getDesktopInputController: jest.fn(() => mockController),
    noteComputerActivity: (...args: unknown[]) => mockDisplay.note(...args),
    endComputerDisplayTurn: (...args: unknown[]) => mockDisplay.end(...args),
  };
});

import { desktopInspect } from '../desktopInspect';
import { desktopControl } from '../desktopControl';

/** 以请求上下文执行 */
function withContext<T>(
  context: Record<string, unknown>,
  run: () => Promise<T>,
): Promise<T> {
  return runWithRequestContext(context, run);
}

describe('桌面工具端到端接线', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('只读动作读取真实后端并记录显示活动', async () => {
    const windows = (await desktopInspect.execute({ action: 'windows' })) as { status: string; details: unknown };
    expect(windows.status).toBe('ok');
    expect(mockBackend.listWindows).toHaveBeenCalled();
    expect(mockDisplay.note).toHaveBeenCalled();

    const capture = (await desktopInspect.execute({ action: 'screenshot' })) as { status: string; details: { path: string } };
    expect(capture.status).toBe('ok');
    expect(capture.details.path).toContain('shot.png');

    const ax = (await desktopInspect.execute({ action: 'ax_snapshot', windowId: '9001' })) as { status: string };
    expect(ax.status).toBe('ok');
    expect(mockBackend.axSnapshot).toHaveBeenCalledWith({ windowId: '9001', maxDepth: undefined, maxNodes: undefined });
  });

  it('能力探测不持有显示', async () => {
    const result = (await desktopInspect.execute({ action: 'capabilities' })) as { status: string };
    expect(result.status).toBe('ok');
    expect(mockDisplay.note).not.toHaveBeenCalled();
  });

  it('打开应用走审批门并在可写交互会话执行', async () => {
    const result = (await withContext({ conversationId: 'thread-tools' }, () =>
      desktopControl.execute({ action: 'open_application', target: 'notepad.exe' }),
    )) as { status: string; details: { launched: boolean; processId: number } };
    expect(result.status).toBe('ok');
    expect(result.details.launched).toBe(true);
    expect(result.details.processId).toBe(4301);
    expect(mockBackend.openApplication).toHaveBeenCalledWith({ target: 'notepad.exe' });
    expect(mockDisplay.note).toHaveBeenCalledWith('thread-tools');
    expect(desktopControl.needsApprovalInput?.({ action: 'open_application' })).toBe(true);
  });

  it('打开应用在只读与无 UI 会话明确拒绝', async () => {
    const readOnly = (await withContext({ conversationId: 't', readOnly: true }, () =>
      desktopControl.execute({ action: 'open_application', target: 'notepad.exe' }),
    )) as { status: string; message: string };
    expect(readOnly.status).toBe('error');
    expect(readOnly.message).toContain('只读');

    const headless = (await withContext({ headless: true }, () =>
      desktopControl.execute({ action: 'open_application', target: 'notepad.exe' }),
    )) as { status: string; message: string };
    expect(headless.status).toBe('error');
    expect(headless.message).toContain('可交互界面');
  });

  it('关闭会话停止 worker 并释放显示', async () => {
    const result = (await withContext({ conversationId: 'thread-close' }, () =>
      desktopControl.execute({ action: 'close_session' }),
    )) as { status: string };
    expect(result.status).toBe('ok');
    expect(mockController.stop).toHaveBeenCalled();
    expect(mockDisplay.end).toHaveBeenCalledWith('thread-close');
  });
});
