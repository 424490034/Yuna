/**
 * @jest-environment node
 */
// info macOS 输入注入用例：cliclick 参数、动作降级、会话状态与控制器平台分派

import type { DesktopBackend } from '../backend';
import {
  buildCliclickArgs,
  CliclickInputInjector,
  parseMacSessionState,
  probeMacInputTool,
  readMacSessionState,
  type MacInputInjector,
} from '../backends/macosInput';
import type { CommandResult, CommandRunner } from '../commandRunner';
import { DesktopInputController } from '../input';
import type { DesktopInputAction, InputWorkerResult } from '../inputActions';
import type { DesktopDisplay } from '../types';

/** 构造成功命令结果 */
function ok(stdout: string): CommandResult {
  return { stdout, stderr: '', exitCode: 0, timedOut: false, spawnError: null };
}

/** 构造失败命令结果 */
function failed(stderr: string, spawnError: string | null = null): CommandResult {
  return { stdout: '', stderr, exitCode: 1, timedOut: false, spawnError };
}

/** 假命令执行器 */
class FakeRunner implements CommandRunner {
  /** 收到的命令 */
  readonly calls: Array<{ file: string; args: string[] }> = [];

  /** 命令处理器 */
  readonly #handler: (file: string, args: string[]) => CommandResult;

  constructor(handler: (file: string, args: string[]) => CommandResult) {
    this.#handler = handler;
  }

  run(file: string, args: string[]): Promise<CommandResult> {
    this.calls.push({ file, args });
    return Promise.resolve(this.#handler(file, args));
  }
}

/** 会话状态输出 */
const SESSION = {
  sessionId: 1,
  sessionActive: true,
  screenLocked: false,
  secureDesktop: false,
  inputDesktopName: 'Default',
  inputDesktopError: null,
  foregroundHandle: null,
};

/** 主显示器 */
const DISPLAY: DesktopDisplay = {
  id: 'D1',
  index: 0,
  label: '显示器 1',
  primary: true,
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1040 },
  scaleFactor: 2,
};

/** 记录动作的假注入器 */
class FakeMacInjector implements MacInputInjector {
  /** 收到的动作 */
  readonly actions: DesktopInputAction[] = [];

  inject(action: DesktopInputAction): Promise<InputWorkerResult> {
    this.actions.push(action);
    if (action.kind === 'type') {
      return Promise.resolve({ kind: 'type', characters: Array.from(action.text).length });
    }
    if (action.kind === 'click' || action.kind === 'move') {
      return Promise.resolve({ kind: action.kind, x: action.x, y: action.y });
    }
    return Promise.resolve({ kind: action.kind });
  }
}

/** 构造 macOS 只读后端 */
function darwinBackend(): DesktopBackend {
  return {
    kind: 'macos',
    platform: 'darwin',
    capabilities: async () => {
      throw new Error('unused');
    },
    listDisplays: async () => [DISPLAY],
    listWindows: async () => [],
    listApplications: async () => [],
    capture: async () => {
      throw new Error('unused');
    },
    axSnapshot: async () => {
      throw new Error('unused');
    },
    axQuery: async () => {
      throw new Error('unused');
    },
    axNode: async () => {
      throw new Error('unused');
    },
    axChildren: async () => [],
    axAttributes: async () => [],
    openApplication: async () => {
      throw new Error('unused');
    },
  };
}

describe('cliclick 参数', () => {
  it('构造移动、点击、输入与拖拽参数', () => {
    expect(buildCliclickArgs({ kind: 'move', x: 1, y: 2 })).toEqual(['m:1,2']);
    expect(buildCliclickArgs({ kind: 'click', x: 3, y: 4 })).toEqual(['c:3,4']);
    expect(buildCliclickArgs({ kind: 'click', x: 3, y: 4, clicks: 2 })).toEqual(['dc:3,4']);
    expect(buildCliclickArgs({ kind: 'click', x: 3, y: 4, button: 'right', clicks: 2 })).toEqual([
      'rc:3,4',
      'w:100',
      'rc:3,4',
    ]);
    expect(buildCliclickArgs({ kind: 'type', text: '你好 world' })).toEqual(['t:你好 world']);
    expect(
      buildCliclickArgs({ kind: 'drag', fromX: 1, fromY: 2, toX: 3, toY: 4, button: 'left' }),
    ).toEqual(['dd:1,2', 'dm:3,4', 'du:3,4']);
  });

  it('构造按键与快捷键参数', () => {
    expect(buildCliclickArgs({ kind: 'press', key: 'enter' })).toEqual(['kp:return']);
    expect(buildCliclickArgs({ kind: 'press', key: 'a', modifiers: ['meta'] })).toEqual([
      'kd:cmd',
      't:a',
      'ku:cmd',
    ]);
    expect(buildCliclickArgs({ kind: 'shortcut', keys: ['meta', 'shift', 'f5'] })).toEqual([
      'kd:cmd,shift',
      'kp:f5',
      'ku:cmd,shift',
    ]);
  });

  it('不支持的动作明确失败', () => {
    expect(() =>
      buildCliclickArgs({ kind: 'click', x: 1, y: 1, button: 'middle' }),
    ).toThrow(/中键/);
    expect(() => buildCliclickArgs({ kind: 'scroll', deltaY: 10 })).toThrow(/滚动/);
    expect(() => buildCliclickArgs({ kind: 'press', key: 'insert' })).toThrow(/不支持按键/);
    expect(() =>
      buildCliclickArgs({ kind: 'drag', fromX: 0, fromY: 0, toX: 1, toY: 1, button: 'right' }),
    ).toThrow(/左键/);
  });
});

describe('cliclick 注入器', () => {
  it('执行真实命令并返回脱敏结果', async () => {
    const runner = new FakeRunner(() => ok(''));
    const injector = new CliclickInputInjector({ runner });
    const result = await injector.inject({ kind: 'type', text: '秘密' });
    expect(result).toEqual({ kind: 'type', characters: 2 });
    expect(runner.calls[0]).toEqual({ file: 'cliclick', args: ['t:秘密'] });
  });

  it('cliclick 缺失或执行失败时明确报错', async () => {
    const missing = new CliclickInputInjector({
      runner: new FakeRunner(() => failed('', 'ENOENT')),
    });
    await expect(missing.inject({ kind: 'move', x: 1, y: 1 })).rejects.toMatchObject({
      code: 'INPUT_FAILED',
      hint: expect.stringContaining('cliclick'),
    });
    const denied = new CliclickInputInjector({ runner: new FakeRunner(() => failed('denied')) });
    await expect(denied.inject({ kind: 'move', x: 1, y: 1 })).rejects.toMatchObject({
      code: 'PROBE_FAILED',
      hint: expect.stringContaining('辅助功能'),
    });
  });

  it('探测 cliclick 是否可用', async () => {
    expect(await probeMacInputTool(new FakeRunner(() => ok('/usr/local/bin/cliclick')))).toBe(true);
    expect(await probeMacInputTool(new FakeRunner(() => failed('', 'ENOENT')))).toBe(false);
  });
});

describe('macOS 会话状态', () => {
  it('解析会话字段并按未知值兜底', () => {
    expect(parseMacSessionState(SESSION)).toEqual(SESSION);
    expect(parseMacSessionState({ sessionActive: 'yes' })).toMatchObject({
      sessionActive: null,
      screenLocked: null,
      sessionId: null,
    });
  });

  it('读取会话状态', async () => {
    const runner = new FakeRunner((file, args) =>
      args.join('\n').includes('CGSessionCopyCurrentDictionary')
        ? ok(JSON.stringify(SESSION))
        : failed('unexpected'),
    );
    await expect(readMacSessionState(runner)).resolves.toEqual(SESSION);
  });
});

describe('输入控制器 macOS 分派', () => {
  it('通过注入器执行点击并换算显示器坐标', async () => {
    const injector = new FakeMacInjector();
    const commandRunner = new FakeRunner((file, args) =>
      args.join('\n').includes('CGSessionCopyCurrentDictionary')
        ? ok(JSON.stringify(SESSION))
        : failed('unexpected'),
    );
    const controller = new DesktopInputController({
      backend: darwinBackend(),
      commandRunner,
      macInjector: injector,
    });
    const summary = await controller.execute({
      action: { kind: 'click', x: 100, y: 50 },
      displayId: 'D1',
      readOnlyMode: false,
      interactiveUi: true,
    });
    expect(summary).toMatchObject({ kind: 'click', x: 100, y: 50 });
    expect(injector.actions).toEqual([{ kind: 'click', x: 100, y: 50 }]);
  });

  it('只读模式拒绝且不触发注入', async () => {
    const injector = new FakeMacInjector();
    const commandRunner = new FakeRunner(() => ok(JSON.stringify(SESSION)));
    const controller = new DesktopInputController({
      backend: darwinBackend(),
      commandRunner,
      macInjector: injector,
    });
    await expect(
      controller.execute({
        action: { kind: 'move', x: 1, y: 1 },
        readOnlyMode: true,
        interactiveUi: true,
      }),
    ).rejects.toMatchObject({ code: 'READ_ONLY' });
    expect(injector.actions).toHaveLength(0);
  });
});
