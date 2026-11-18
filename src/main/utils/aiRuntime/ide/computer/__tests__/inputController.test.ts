/**
 * @jest-environment node
 */
// info 输入控制器端到端编排用例：安全门拒绝、显示器相对坐标、文本脱敏与 Escape 恢复

import type { DesktopBackend } from '../backend';
import { DesktopInputController } from '../input';
import type {
  InputWorkerProcess,
} from '../inputSupervisor';
import type { WireInputAction } from '../inputWire';
import type { PowerShellResult, PowerShellRunner } from '../powershell';
import type { DesktopScreenState } from '../types';

/** 活动桌面会话探测结果 */
const ACTIVE_SESSION = {
  ok: true,
  sessionId: 1,
  connectState: 0,
  desktopName: 'Default',
  desktopError: 0,
  foregroundHandle: 11,
  visibleWindowCount: 4,
};

/** 构造 PowerShell 结果 */
function resultOf(value: unknown): PowerShellResult {
  return {
    stdout: JSON.stringify(value),
    stderr: '',
    exitCode: 0,
    timedOut: false,
  };
}

/** 假输入 worker */
class FakeWorker implements InputWorkerProcess {
  pid = 4242;

  /** 收到的 wire 动作 */
  readonly actions: WireInputAction[] = [];

  /** 下一次是否返回 Escape 停止 */
  escapeNext = false;

  /** 输出订阅 */
  private stdoutHandler: ((chunk: string) => void) | null = null;

  /** 退出订阅 */
  private exitHandler: ((code: number | null) => void) | null = null;

  write(chunk: string): void {
    for (const line of chunk.split(/\r?\n/)) {
      if (line.trim() === '') continue;
      const request = JSON.parse(line) as { id: string; action: WireInputAction };
      this.actions.push(request.action);
      const response = this.escapeNext
        ? { id: request.id, ok: false, code: 'ESCAPE_STOPPED', reason: '用户按下 Escape' }
        : {
            id: request.id,
            ok: true,
            result: {
              kind: request.action.kind,
              characters: request.action.kind === 'type' ? request.action.text.length : 0,
              x: 900,
              y: 400,
            },
          };
      this.escapeNext = false;
      queueMicrotask(() => this.stdoutHandler?.(`${JSON.stringify(response)}\n`));
    }
  }

  endInput(): void {
    queueMicrotask(() => this.exitHandler?.(0));
  }

  onStdout(handler: (chunk: string) => void): void {
    this.stdoutHandler = handler;
  }

  onStderr(): void {
    // info 控制器不消费 stderr
  }

  onExit(handler: (code: number | null) => void): void {
    this.exitHandler = handler;
  }

  kill(): boolean {
    queueMicrotask(() => this.exitHandler?.(1));
    return true;
  }
}

/** 构造假只读后端 */
function backendOf(kind: 'windows' | 'unsupported' = 'windows'): DesktopBackend {
  return {
    kind,
    platform: kind === 'windows' ? 'win32' : 'other',
    capabilities: jest.fn(),
    listDisplays: jest.fn(async () => [
      {
        id: 'D1',
        index: 0,
        label: '显示器 1',
        primary: true,
        bounds: { x: -1920, y: 0, width: 1920, height: 1080 },
        workArea: { x: -1920, y: 0, width: 1920, height: 1040 },
        scaleFactor: 1,
      },
    ]),
    listWindows: jest.fn(),
    listApplications: jest.fn(),
    capture: jest.fn(),
    axSnapshot: jest.fn(),
    axQuery: jest.fn(),
    axNode: jest.fn(),
    axChildren: jest.fn(),
    axAttributes: jest.fn(),
    openApplication: jest.fn(),
  } as unknown as DesktopBackend;
}

/** 构造控制器与假 worker */
function createHarness(screen: unknown = ACTIVE_SESSION): {
  controller: DesktopInputController;
  workers: FakeWorker[];
} {
  const workers: FakeWorker[] = [];
  const runner: PowerShellRunner = {
    run: jest.fn(async () => resultOf(screen)),
  };
  const controller = new DesktopInputController({
    backend: backendOf(),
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
  return { controller, workers };
}

/** 活动会话状态（测试辅助） */
function activeState(): DesktopScreenState {
  return {
    sessionId: 1,
    sessionActive: true,
    screenLocked: false,
    secureDesktop: false,
    inputDesktopName: 'Default',
    inputDesktopError: 0,
    foregroundHandle: 11,
  };
}

describe('DesktopInputController', () => {
  it('只读模式拒绝输入且不拉起 worker', async () => {
    const { controller, workers } = createHarness();
    await expect(
      controller.execute({
        action: { kind: 'click', x: 10, y: 20 },
        readOnlyMode: true,
        interactiveUi: true,
      }),
    ).rejects.toMatchObject({ code: 'READ_ONLY' });
    expect(workers).toHaveLength(0);
    expect(activeState().screenLocked).toBe(false);
  });

  it('锁屏或安全桌面拒绝输入', async () => {
    const { controller } = createHarness({ ...ACTIVE_SESSION, desktopName: 'Winlogon' });
    await expect(
      controller.execute({
        action: { kind: 'move', x: 10, y: 20 },
        readOnlyMode: false,
        interactiveUi: true,
      }),
    ).rejects.toMatchObject({ code: 'SECURE_DESKTOP' });
  });

  it('无交互 UI 时拒绝输入', async () => {
    const { controller } = createHarness();
    await expect(
      controller.execute({
        action: { kind: 'move', x: 10, y: 20 },
        readOnlyMode: false,
        interactiveUi: false,
      }),
    ).rejects.toMatchObject({ code: 'HEADLESS_REFUSED' });
  });

  it('指定显示器时把相对坐标换算为虚拟屏幕绝对坐标', async () => {
    const { controller, workers } = createHarness();
    await controller.execute({
      action: { kind: 'click', x: 100, y: 50 },
      displayId: 'D1',
      readOnlyMode: false,
      interactiveUi: true,
    });
    const click = workers[0]?.actions.find((action) => action.kind === 'click');
    expect(click).toBeDefined();
    if (click?.kind !== 'click') return;
    expect(click.points.at(-1)).toEqual({ x: -1820, y: 50 });
  });

  it('文本输入结果脱敏，不含原文', async () => {
    const { controller } = createHarness();
    const summary = await controller.execute({
      action: { kind: 'type', text: 'secret-value' },
      readOnlyMode: false,
      interactiveUi: true,
    });
    expect(summary.redacted).toBe(true);
    expect(summary.characters).toBe(12);
    expect(JSON.stringify(summary)).not.toContain('secret');
  });

  it('Escape 停止后拒绝后续输入，用户确认后可恢复', async () => {
    const { controller, workers } = createHarness();
    // info 首次动作拉起 worker 后再触发 Escape
    await controller.execute({
      action: { kind: 'move', x: 1, y: 1 },
      readOnlyMode: false,
      interactiveUi: true,
    });
    const active = workers[0]!;
    active.escapeNext = true;
    await expect(
      controller.execute({
        action: { kind: 'move', x: 2, y: 2 },
        readOnlyMode: false,
        interactiveUi: true,
      }),
    ).rejects.toMatchObject({ code: 'ESCAPE_STOPPED' });
    const before = active.actions.filter((action) => action.kind === 'move').length;
    await expect(
      controller.execute({
        action: { kind: 'move', x: 3, y: 3 },
        readOnlyMode: false,
        interactiveUi: true,
      }),
    ).rejects.toMatchObject({ code: 'ESCAPE_STOPPED' });
    expect(active.actions.filter((action) => action.kind === 'move')).toHaveLength(before);
    await controller.resume();
    await controller.execute({
      action: { kind: 'move', x: 4, y: 4 },
      readOnlyMode: false,
      interactiveUi: true,
    });
    expect(active.actions.filter((action) => action.kind === 'move')).toHaveLength(before + 1);
  });
});
