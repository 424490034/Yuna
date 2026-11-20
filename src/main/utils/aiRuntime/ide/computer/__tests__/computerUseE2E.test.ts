/**
 * @jest-environment node
 */
// info 电脑操作端到端用例：应用/窗口/截图/只读 AX、输入停止、崩溃重启与显示释放
// info 使用真实控制器、安全门与监督器，只替换平台只读后端与输入 worker 通道

import type { DisplayAwakeHold, DisplayAwakeKeeper } from '../displayAwake';
import type { DisplayLifecycle as DisplayLifecycleClass } from '../displayLifecycle';
import type { DesktopBackend } from '../backend';
import { DesktopInputController } from '../input';
import type { InputWorkerProcess } from '../inputSupervisor';
import type { WireInputAction } from '../inputWire';
import type { PowerShellResult, PowerShellRunner } from '../powershell';
import type {
  DesktopCaptureRequest,
  DesktopDisplay,
  DesktopWindow,
} from '../types';

/** 活动桌面会话探测结果 */
const ACTIVE_SESSION = {
  ok: true,
  sessionId: 1,
  connectState: 0,
  desktopName: 'Default',
  desktopError: 0,
  foregroundHandle: 21,
  visibleWindowCount: 3,
};

/** 主显示器 */
const DISPLAY: DesktopDisplay = {
  id: 'D1',
  index: 0,
  label: '显示器 1（主）',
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
  title: '便签 - 测试',
  className: 'Notepad',
  processId: 3301,
  processName: 'notepad.exe',
  processPath: null,
  bounds: { x: 100, y: 120, width: 800, height: 600 },
  minimized: false,
  active: true,
};

/** 构造 PowerShell 结果 */
function resultOf(value: unknown): PowerShellResult {
  return { stdout: JSON.stringify(value), stderr: '', exitCode: 0, timedOut: false };
}

/** 可崩溃的假输入 worker */
class FakeWorker implements InputWorkerProcess {
  pid = 5151;

  /** 收到的动作 */
  readonly actions: WireInputAction[] = [];

  /** 下一次返回 Escape 停止 */
  escapeNext = false;

  /** 收到动作后立即崩溃 */
  crashNext = false;

  /** 输出订阅 */
  #stdout: ((chunk: string) => void) | null = null;

  /** 退出订阅 */
  #exit: ((code: number | null) => void) | null = null;

  write(chunk: string): void {
    for (const line of chunk.split(/\r?\n/)) {
      if (line.trim() === '') {
        continue;
      }
      const request = JSON.parse(line) as { id: string; action: WireInputAction };
      this.actions.push(request.action);
      if (this.crashNext) {
        this.crashNext = false;
        queueMicrotask(() => this.#exit?.(1));
        return;
      }
      const response = this.escapeNext
        ? { id: request.id, ok: false, code: 'ESCAPE_STOPPED', reason: '用户按下 Escape' }
        : {
            id: request.id,
            ok: true,
            result: {
              kind: request.action.kind,
              characters: request.action.kind === 'type' ? request.action.text.length : 0,
              x: 500,
              y: 300,
            },
          };
      this.escapeNext = false;
      queueMicrotask(() => this.#stdout?.(`${JSON.stringify(response)}\n`));
    }
  }

  endInput(): void {
    queueMicrotask(() => this.#exit?.(0));
  }

  onStdout(handler: (chunk: string) => void): void {
    this.#stdout = handler;
  }

  onStderr(): void {
    // info 测试不消费 stderr
  }

  onExit(handler: (code: number | null) => void): void {
    this.#exit = handler;
  }

  kill(): boolean {
    queueMicrotask(() => this.#exit?.(1));
    return true;
  }
}

/** 可观测的假只读后端 */
class FakeBackend implements DesktopBackend {
  /** 后端种类 */
  readonly kind = 'windows' as const;

  /** 平台 */
  readonly platform = 'win32' as const;

  /** 打开过的目标 */
  readonly opened: string[] = [];

  /** 截图请求 */
  readonly captures: DesktopCaptureRequest[] = [];

  capabilities = jest.fn(async () => ({
    backend: 'windows' as const,
    platform: 'win32' as const,
    capturePermission: 'granted' as const,
    windowPermission: 'granted' as const,
    axPermission: 'granted' as const,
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
      approvalKey: 'computer.control' as const,
      defaultDecision: 'always-ask' as const,
      inputActionsImplemented: true,
      interactiveSession: true,
      controlAllowed: true,
      refusalReason: null,
    },
    hints: [],
    probedAt: new Date().toISOString(),
  }));

  async listDisplays(): Promise<DesktopDisplay[]> {
    return [DISPLAY];
  }

  async listWindows(displayId?: string): Promise<DesktopWindow[]> {
    void displayId;
    return [WINDOW];
  }

  async listApplications() {
    return [{ processId: 3301, name: 'notepad.exe', windowIds: ['9001'], titles: [WINDOW.title] }];
  }

  async capture(request: DesktopCaptureRequest = {}) {
    this.captures.push(request);
    return {
      displayId: 'D1',
      path: 'C:\\cache\\computer\\e2e.png',
      width: 800,
      height: 600,
      coordinateWidth: 1920,
      coordinateHeight: 1080,
      region: { x: 100, y: 120, width: 800, height: 600 },
      screenState: (await this.capabilities()).screenState,
      notice: null,
    };
  }

  async axSnapshot(request?: unknown) {
    void request;
    return {
      windowId: '9001',
      windowTitle: WINDOW.title,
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
      text: 'edit "文本编辑器"',
      truncated: false,
    };
  }

  async axQuery(request?: unknown) {
    void request;
    return this.axSnapshot();
  }

  async axNode() {
    return (await this.axSnapshot()).nodes[0]!;
  }

  async axChildren() {
    return [];
  }

  async axAttributes() {
    return [];
  }

  async openApplication(request: { target: string }) {
    this.opened.push(request.target);
    return {
      launched: true,
      backend: this.kind,
      command: 'Start-Process',
      processId: 3301,
      note: null,
    };
  }
}

/** 假显示断言 */
class FakeKeeper implements DisplayAwakeKeeper {
  /** 创建过的断言 */
  readonly holds: Array<DisplayAwakeHold & { stopped: boolean }> = [];

  /** 种类 */
  readonly kind = 'windows' as const;

  /** 原因 */
  readonly reason = null;

  start(): DisplayAwakeHold {
    const hold = { stopped: false, stop: () => void (hold.stopped = true) };
    this.holds.push(hold);
    return hold;
  }

  pid(): number | undefined {
    return 6161;
  }
}

/** 构造端到端测试夹具 */
function harness(): {
  backend: FakeBackend;
  controller: DesktopInputController;
  workers: FakeWorker[];
} {
  const backend = new FakeBackend();
  const workers: FakeWorker[] = [];
  const runner: PowerShellRunner = { run: jest.fn(async () => resultOf(ACTIVE_SESSION)) };
  const controller = new DesktopInputController({
    backend,
    runner,
    supervisor: {
      spawn: () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      killTree: async () => undefined,
      requestTimeoutMs: 1_000,
      stopTimeoutMs: 100,
    },
  });
  return { backend, controller, workers };
}

describe('电脑操作全链路', () => {
  it('打开应用→读窗口→点击→输入→截图→只读AX→关闭并复用会话', async () => {
    const { backend, controller, workers } = harness();

    const opened = await backend.openApplication({ target: 'notepad.exe' });
    expect(opened.launched).toBe(true);
    expect(backend.opened).toEqual(['notepad.exe']);

    const windows = await backend.listWindows('D1');
    expect(windows[0]?.title).toContain('便签');
    const applications = await backend.listApplications();
    expect(applications[0]?.name).toBe('notepad.exe');

    const click = await controller.execute({
      action: { kind: 'click', x: 200, y: 150 },
      displayId: 'D1',
      readOnlyMode: false,
      interactiveUi: true,
    });
    expect(click.kind).toBe('click');
    const typed = await controller.execute({
      action: { kind: 'type', text: '端到端验证' },
      readOnlyMode: false,
      interactiveUi: true,
    });
    expect(typed.characters).toBe(5);
    expect(JSON.stringify(typed)).not.toContain('端到端验证');
    const inputs = workers[0]!.actions.filter((action) => action.kind !== 'close');
    expect(inputs[0]?.kind).toBe('click');
    expect(inputs[1]?.kind).toBe('type');

    const capture = await backend.capture({
      displayId: windows[0]!.displayId,
      region: { x: 100, y: 120, width: 800, height: 600 },
    });
    expect(capture.width).toBe(800);
    expect(backend.captures).toHaveLength(1);

    const snapshot = await backend.axSnapshot({ windowId: windows[0]!.id, maxNodes: 50 });
    expect(snapshot.nodes[0]?.role).toBe('edit');

    await controller.stop();
    expect(controller.status().state).toBe('stopped');
    expect(workers[0]!.actions.at(-1)?.kind).toBe('close');

    // info 关闭会话后再次输入会重建 worker，会话状态可恢复且无孤儿进程
    await controller.execute({
      action: { kind: 'move', x: 10, y: 10 },
      readOnlyMode: false,
      interactiveUi: true,
    });
    expect(workers).toHaveLength(2);
    expect(controller.status().state).toBe('ready');
  });

  it('只读、无 UI、锁屏与安全桌面拒绝输入且不拉起 worker', async () => {
    const { controller, workers } = harness();
    await expect(
      controller.execute({
        action: { kind: 'click', x: 1, y: 1 },
        readOnlyMode: true,
        interactiveUi: true,
      }),
    ).rejects.toMatchObject({ code: 'READ_ONLY' });
    await expect(
      controller.execute({
        action: { kind: 'click', x: 1, y: 1 },
        readOnlyMode: false,
        interactiveUi: false,
      }),
    ).rejects.toMatchObject({ code: 'HEADLESS_REFUSED' });
    expect(workers).toHaveLength(0);

    const locked = new DesktopInputController({
      backend: new FakeBackend(),
      runner: { run: jest.fn(async () => resultOf({ ...ACTIVE_SESSION, desktopName: 'Winlogon' })) },
      supervisor: { spawn: () => new FakeWorker(), killTree: async () => undefined },
    });
    await expect(
      locked.execute({
        action: { kind: 'click', x: 1, y: 1 },
        readOnlyMode: false,
        interactiveUi: true,
      }),
    ).rejects.toMatchObject({ code: 'SECURE_DESKTOP' });
  });

  it('用户 Escape 停止后拒绝输入，确认恢复后继续', async () => {
    const { controller, workers } = harness();
    await controller.execute({
      action: { kind: 'move', x: 1, y: 1 },
      readOnlyMode: false,
      interactiveUi: true,
    });
    workers[0]!.escapeNext = true;
    await expect(
      controller.execute({
        action: { kind: 'move', x: 2, y: 2 },
        readOnlyMode: false,
        interactiveUi: true,
      }),
    ).rejects.toMatchObject({ code: 'ESCAPE_STOPPED' });
    await expect(
      controller.execute({
        action: { kind: 'move', x: 3, y: 3 },
        readOnlyMode: false,
        interactiveUi: true,
      }),
    ).rejects.toMatchObject({ code: 'ESCAPE_STOPPED' });

    await controller.resume();
    await controller.execute({
      action: { kind: 'move', x: 4, y: 4 },
      readOnlyMode: false,
      interactiveUi: true,
    });
    expect(controller.status().escapeStopped).toBe(false);
  });

  it('worker 崩溃后拒绝在途动作并可重启', async () => {
    const { controller, workers } = harness();
    await controller.execute({
      action: { kind: 'move', x: 0, y: 0 },
      readOnlyMode: false,
      interactiveUi: true,
    });
    workers[0]!.crashNext = true;
    await expect(
      controller.execute({
        action: { kind: 'move', x: 1, y: 1 },
        readOnlyMode: false,
        interactiveUi: true,
      }),
    ).rejects.toMatchObject({ code: 'WORKER_EXITED' });

    await controller.execute({
      action: { kind: 'move', x: 3, y: 3 },
      readOnlyMode: false,
      interactiveUi: true,
    });
    expect(workers).toHaveLength(2);
    expect(controller.status().restarts).toBe(1);
  });

  it('显示释放只停止断言进程，输入 worker 与会话保持可用', async () => {
    const { controller, workers } = harness();
    const keeper = new FakeKeeper();
    const { DisplayLifecycle } = jest.requireActual('../displayLifecycle') as {
      DisplayLifecycle: typeof DisplayLifecycleClass;
    };
    const lifecycle = new DisplayLifecycle({ keeperFactory: () => keeper, graceMs: 1_000 });
    await controller.execute({
      action: { kind: 'move', x: 1, y: 1 },
      readOnlyMode: false,
      interactiveUi: true,
    });
    lifecycle.beginTurn('thread-cu9');
    lifecycle.noteActivity('thread-cu9');
    expect(lifecycle.status('thread-cu9').holding).toBe(true);

    lifecycle.pauseForDialog('thread-cu9');
    expect(lifecycle.status('thread-cu9')).toMatchObject({ phase: 'paused', holding: false });
    expect(controller.status().state).toBe('ready');
    expect(workers).toHaveLength(1);

    lifecycle.resumeAfterDialog('thread-cu9');
    lifecycle.noteActivity('thread-cu9');
    expect(keeper.holds).toHaveLength(2);
    lifecycle.endTurn('thread-cu9');
    expect(lifecycle.status('thread-cu9').holding).toBe(false);
    expect(controller.status().state).toBe('ready');
  });
});
