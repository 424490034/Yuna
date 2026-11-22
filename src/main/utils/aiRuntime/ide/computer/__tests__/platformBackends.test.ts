/**
 * @jest-environment node
 */
// info 跨平台后端用例：平台选择、macOS/Linux 真实命令编排、不可用能力明确拒绝

import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createDesktopBackend } from '../backend';
import {
  parseXrandrDisplays,
  parseWmctrlWindows,
} from '../backends/linux';
import type { CommandResult, CommandRunner } from '../commandRunner';
import { readPngSize } from '../pngSize';
import { MAC_WINDOWS_JXA } from '../scripts/macos';
import type { DesktopRect } from '../types';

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
  readonly #handler: (file: string, args: string[]) => CommandResult | Promise<CommandResult>;

  constructor(handler: (file: string, args: string[]) => CommandResult | Promise<CommandResult>) {
    this.#handler = handler;
  }

  run(file: string, args: string[]): Promise<CommandResult> {
    this.calls.push({ file, args });
    return Promise.resolve(this.#handler(file, args));
  }
}

/** 构造 24 字节 PNG 头（仅含宽高） */
function pngHeader(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0);
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

/** macOS 显示器原始数据 */
const MAC_DISPLAYS = [
  {
    id: 'screen-1',
    x: 0,
    y: 0,
    width: 2560,
    height: 1440,
    workWidth: 2560,
    workHeight: 1400,
    scaleFactor: 2,
    primary: true,
  },
  {
    id: 'screen-2',
    x: 2560,
    y: 0,
    width: 1920,
    height: 1080,
    workWidth: 1920,
    workHeight: 1040,
    scaleFactor: 1,
    primary: false,
  },
];

/** macOS 窗口原始数据 */
const MAC_WINDOWS = [
  {
    handle: 101,
    title: '备忘录',
    processId: 501,
    processName: 'Notes',
    x: 10,
    y: 20,
    width: 800,
    height: 600,
  },
];

/** macOS 控件树原始节点 */
const MAC_AX_NODES = [
  {
    path: [0],
    runtimeId: [0],
    role: 'AXWindow',
    name: '备忘录',
    automationId: '',
    className: '',
    value: null,
    bounds: { x: 10, y: 20, width: 800, height: 600 },
    enabled: true,
    offscreen: false,
    childCount: 1,
    depth: 0,
  },
  {
    path: [0, 0],
    runtimeId: [0, 0],
    role: 'AXTextArea',
    name: '正文',
    automationId: '',
    className: '',
    value: '内容',
    bounds: { x: 20, y: 60, width: 700, height: 500 },
    enabled: true,
    offscreen: false,
    childCount: 0,
    depth: 1,
  },
];

/** 构造 macOS 控件树命令路由 */
function macAxRunner(axResult: CommandResult): FakeRunner {
  return new FakeRunner((file, args) => {
    const script = args.join('\n');
    if (script.includes('applicationProcesses')) {
      return axResult;
    }
    if (script.includes('CGWindowListCopyWindowInfo')) {
      return ok(JSON.stringify(MAC_WINDOWS));
    }
    return ok(JSON.stringify(MAC_DISPLAYS));
  });
}

describe('跨平台后端选择', () => {
  it('macOS 选择真实命令后端', () => {
    const backend = createDesktopBackend({
      platform: 'darwin',
      commandRunner: new FakeRunner(() => ok('[]')),
    });
    expect(backend.kind).toBe('macos');
    expect(backend.platform).toBe('darwin');
  });

  it('Linux Wayland 会话降级为真实 Wayland 后端并跳过未接入能力', async () => {
    const backend = createDesktopBackend({
      platform: 'linux',
      commandRunner: new FakeRunner(() => ok('')),
      sessionType: 'wayland',
      env: {},
    });
    expect(backend.kind).toBe('wayland');
    const capabilities = await backend.capabilities();
    expect(capabilities.backend).toBe('wayland');
    expect(capabilities.controlPolicy.controlAllowed).toBe(false);
    expect(capabilities.hints.join('\n')).toContain('Wayland');
    expect(capabilities.skipped?.map((item) => item.feature)).toEqual(
      expect.arrayContaining(['window-enumeration', 'ax', 'input']),
    );
    await expect(backend.listWindows()).rejects.toMatchObject({
      code: 'UNSUPPORTED_PLATFORM',
    });
  });

  it('未接入平台明确拒绝并提示只读探测范围', async () => {
    const backend = createDesktopBackend({
      platform: 'freebsd',
      commandRunner: new FakeRunner(() => ok('')),
    });
    expect(backend.kind).toBe('unsupported');
    const capabilities = await backend.capabilities();
    expect(capabilities.hints.join('\n')).toContain('freebsd');
    await expect(backend.listDisplays()).rejects.toMatchObject({
      code: 'UNSUPPORTED_PLATFORM',
    });
  });
});

describe('macOS 后端', () => {
  it('读取显示器并保持主显示器优先', async () => {
    const runner = new FakeRunner(() => ok(JSON.stringify(MAC_DISPLAYS)));
    const backend = createDesktopBackend({ platform: 'darwin', commandRunner: runner });
    const displays = await backend.listDisplays();
    expect(displays).toHaveLength(2);
    expect(displays[0]?.id).toBe('screen-1');
    expect(displays[0]?.primary).toBe(true);
    expect(displays[1]?.bounds.x).toBe(2560);
    expect(runner.calls[0]?.file).toBe('osascript');
  });

  it('读取窗口并保留进程与坐标', async () => {
    const runner = new FakeRunner((file) =>
      ok(file === 'osascript' && runner.calls.length === 2 ? JSON.stringify(MAC_WINDOWS) : JSON.stringify(MAC_DISPLAYS)),
    );
    const backend = createDesktopBackend({ platform: 'darwin', commandRunner: runner });
    const windows = await backend.listWindows();
    expect(windows).toHaveLength(1);
    expect(windows[0]).toMatchObject({
      id: '101',
      title: '备忘录',
      processId: 501,
      processName: 'Notes',
    });
  });

  it('截图使用 screencapture 并读取真实像素尺寸', async () => {
    const runner = new FakeRunner(async (file, args) => {
      if (file === 'screencapture') {
        const output = args.at(-1)!;
        await fs.writeFile(output, pngHeader(640, 480));
        return ok('');
      }
      return ok(JSON.stringify(MAC_DISPLAYS));
    });
    const backend = createDesktopBackend({ platform: 'darwin', commandRunner: runner });
    const outputPath = join(tmpdir(), `yuna-mac-capture-${Date.now()}.png`);
    const capture = await backend.capture({ region: { x: 0, y: 0, width: 320, height: 240 }, outputPath });
    expect(capture.width).toBe(640);
    expect(capture.height).toBe(480);
    expect(capture.coordinateWidth).toBe(2560);
    const call = runner.calls.find((item) => item.file === 'screencapture');
    expect(call?.args).toContain('-R');
    await fs.unlink(outputPath).catch(() => undefined);
  });

  it('控件树读取通过 System Events 返回真实节点', async () => {
    const runner = macAxRunner(
      ok(
        JSON.stringify({
          ok: true,
          windowTitle: '备忘录',
          nodes: MAC_AX_NODES,
          truncated: false,
        }),
      ),
    );
    const backend = createDesktopBackend({ platform: 'darwin', commandRunner: runner });
    const snapshot = await backend.axSnapshot({ windowId: '101' });
    expect(snapshot.nodes).toHaveLength(2);
    expect(snapshot.nodes[0]?.role).toBe('axwindow');
    expect(snapshot.nodes[1]?.value).toBe('内容');
    const children = await backend.axChildren({
      ref: snapshot.nodes[0]!.ref,
      windowId: '101',
    });
    expect(children).toHaveLength(1);
    expect(children[0]?.name).toBe('正文');
  });

  it('控件树读取被拒绝时提示辅助功能授权', async () => {
    const runner = macAxRunner(failed('not allowed'));
    const backend = createDesktopBackend({ platform: 'darwin', commandRunner: runner });
    await expect(backend.axSnapshot({ windowId: '101' })).rejects.toMatchObject({
      code: 'PROBE_FAILED',
      hint: expect.stringContaining('辅助功能'),
    });
  });

  it('打开应用使用 open 命令', async () => {
    const runner = new FakeRunner(() => ok(''));
    const backend = createDesktopBackend({ platform: 'darwin', commandRunner: runner });
    const result = await backend.openApplication({ target: 'Calculator', app: 'Calculator' });
    expect(result.launched).toBe(true);
    expect(runner.calls[0]).toEqual({ file: 'open', args: ['-a', 'Calculator', 'Calculator'] });
  });

  it('前置应用窗口标记为活动，其余窗口保持非活动', async () => {
    const raw = [
      {
        handle: 11,
        title: '前置',
        processId: 601,
        processName: 'Front',
        x: 0,
        y: 0,
        width: 800,
        height: 600,
        onScreen: true,
        active: true,
      },
      {
        handle: 12,
        title: '后台',
        processId: 602,
        processName: 'Back',
        x: 20,
        y: 20,
        width: 400,
        height: 300,
        onScreen: true,
        active: false,
      },
    ];
    const runner = new FakeRunner((file) =>
      ok(file === 'osascript' && runner.calls.length === 2 ? JSON.stringify(raw) : JSON.stringify(MAC_DISPLAYS)),
    );
    const backend = createDesktopBackend({ platform: 'darwin', commandRunner: runner });
    const windows = await backend.listWindows();
    expect(windows.find((item) => item.handle === 11)?.active).toBe(true);
    expect(windows.find((item) => item.handle === 12)?.active).toBe(false);
  });

  it('能力结果按辅助功能 UI elements enabled 读取输入权限并保持跳过', async () => {
    const runner = new FakeRunner((file, args) => {
      if (file === 'osascript' && args.includes('-e')) {
        return ok('false');
      }
      return ok('[]');
    });
    const backend = createDesktopBackend({ platform: 'darwin', commandRunner: runner });
    const capabilities = await backend.capabilities();
    const skipped = capabilities.skipped?.map((item) => item.feature) ?? [];
    expect(skipped).toContain('input');
    expect(capabilities.hints.join('\n')).toContain('输入注入');
  });

  it('窗口枚举包含最小化与其他空间窗口并计算遮挡', async () => {
    const raw = [
      {
        handle: 1,
        title: '前置全屏',
        processId: 1,
        processName: 'Cover',
        x: 0,
        y: 0,
        width: 2560,
        height: 1440,
        onScreen: true,
      },
      {
        handle: 2,
        title: '被遮挡',
        processId: 2,
        processName: 'Target',
        x: 100,
        y: 100,
        width: 400,
        height: 300,
        onScreen: true,
      },
      {
        handle: 3,
        title: '最小化',
        processId: 3,
        processName: 'Hidden',
        x: 0,
        y: 0,
        width: 400,
        height: 300,
        onScreen: false,
      },
    ];
    const runner = new FakeRunner((file) =>
      ok(file === 'osascript' && runner.calls.length === 2 ? JSON.stringify(raw) : JSON.stringify(MAC_DISPLAYS)),
    );
    const backend = createDesktopBackend({ platform: 'darwin', commandRunner: runner });
    const windows = await backend.listWindows();
    expect(windows).toHaveLength(3);
    expect(windows.find((item) => item.handle === 2)?.covered).toBe(true);
    expect(windows.find((item) => item.handle === 1)?.covered).toBe(false);
    expect(windows.find((item) => item.handle === 3)?.minimized).toBe(true);
    expect(windows.find((item) => item.handle === 3)?.onScreen).toBe(false);
    expect(windows.find((item) => item.handle === 3)?.covered).toBe(false);
    expect(MAC_WINDOWS_JXA).toContain('kCGWindowListOptionAll');
  });
});

describe('Linux X11 后端', () => {
  /** xrandr 输出样例 */
  const XRANDR = [
    'Screen 0: minimum 8 x 8, current 4480 x 1440, maximum 32767 x 32767',
    'eDP-1 connected primary 2560x1440+0+0 (normal left inverted right x axis y axis) 344mm x 194mm',
    'HDMI-1 connected 1920x1080+2560+0 (normal left inverted right x axis y axis) 527mm x 296mm',
  ].join('\n');

  it('解析 xrandr 显示器几何', () => {
    const displays = parseXrandrDisplays(XRANDR);
    expect(displays).toHaveLength(2);
    expect(displays[0]).toMatchObject({
      id: 'eDP-1',
      primary: true,
      bounds: { x: 0, y: 0, width: 2560, height: 1440 } satisfies DesktopRect,
    });
    expect(displays[1]?.bounds).toEqual({ x: 2560, y: 0, width: 1920, height: 1080 });
  });

  it('解析 wmctrl 窗口并归属显示器', () => {
    const displays = parseXrandrDisplays(XRANDR);
    const line = '0x03a00007  0 501  10 20   800 600  Notes.Reminders  备忘录';
    const windows = parseWmctrlWindows(line, displays);
    expect(windows).toHaveLength(1);
    expect(windows[0]).toMatchObject({
      handle: 0x03a00007,
      processId: 501,
      processName: 'Notes.Reminders',
      title: '备忘录',
      displayId: 'eDP-1',
      bounds: { x: 10, y: 20, width: 800, height: 600 },
    });
  });

  it('截图在 import 缺失时回退 scrot', async () => {
    const runner = new FakeRunner(async (file, args) => {
      if (file === 'xrandr') return ok(XRANDR);
      if (file === 'which') return ok('');
      if (file === 'import') return failed('', 'ENOENT');
      if (file === 'scrot') {
        await fs.writeFile(args.at(-1)!, pngHeader(320, 240));
        return ok('');
      }
      return failed('unexpected');
    });
    const backend = createDesktopBackend({
      platform: 'linux',
      commandRunner: runner,
      sessionType: 'x11',
    });
    const outputPath = join(tmpdir(), `yuna-linux-capture-${Date.now()}.png`);
    const capture = await backend.capture({ outputPath });
    expect(capture.width).toBe(320);
    expect(runner.calls.some((item) => item.file === 'scrot')).toBe(true);
    await fs.unlink(outputPath).catch(() => undefined);
  });

  it('控件树读取明确拒绝并提示 AT-SPI 未接入', async () => {
    const runner = new FakeRunner(() => ok(XRANDR));
    const backend = createDesktopBackend({
      platform: 'linux',
      commandRunner: runner,
      sessionType: 'x11',
    });
    await expect(backend.axSnapshot({ windowId: '1' })).rejects.toMatchObject({
      code: 'AX_UNAVAILABLE',
    });
  });

  it('打开应用使用 xdg-open', async () => {
    const runner = new FakeRunner(() => ok(''));
    const backend = createDesktopBackend({
      platform: 'linux',
      commandRunner: runner,
      sessionType: 'x11',
    });
    const result = await backend.openApplication({ target: '/tmp/demo.txt' });
    expect(result.launched).toBe(true);
    expect(runner.calls[0]).toEqual({ file: 'xdg-open', args: ['/tmp/demo.txt'] });
  });

  it('读取堆叠顺序并标记活动、最小化与遮挡窗口', async () => {
    const WMCTRL = [
      '0x00200001  0 501  100 100  400 300  Demo.Target  目标',
      '0x00200002  0 502  0 0  1920 1080  Demo.Cover  覆盖',
      '0x00200003  0 503  0 0  300 200  Demo.Hidden  隐藏',
    ].join('\n');
    const runner = new FakeRunner((file, args) => {
      if (file === 'xrandr') return ok(XRANDR);
      if (file === 'wmctrl') return ok(WMCTRL);
      if (file === 'xprop' && args[0] === '-root') {
        return ok(
          [
            '_NET_CLIENT_LIST_STACKING(WINDOW): window id # 0x200001, 0x200002',
            '_NET_ACTIVE_WINDOW(WINDOW): window id # 0x200001',
          ].join('\n'),
        );
      }
      if (file === 'xprop' && args[1] === '0x200003') {
        return ok('_NET_WM_STATE(ATOM) = _NET_WM_STATE_HIDDEN');
      }
      return ok('_NET_WM_STATE(ATOM) =');
    });
    const backend = createDesktopBackend({
      platform: 'linux',
      commandRunner: runner,
      sessionType: 'x11',
    });
    const windows = await backend.listWindows();
    const byHandle = new Map(windows.map((item) => [item.handle, item]));
    expect(byHandle.get(0x200001)?.active).toBe(true);
    expect(byHandle.get(0x200001)?.covered).toBe(true);
    expect(byHandle.get(0x200002)?.covered).toBe(false);
    expect(byHandle.get(0x200003)?.minimized).toBe(true);
    expect(byHandle.get(0x200003)?.onScreen).toBe(false);
  });

  it('xprop 不可用时窗口读取不伪造最小化状态', async () => {
    const runner = new FakeRunner((file) => {
      if (file === 'xrandr') return ok(XRANDR);
      if (file === 'wmctrl') {
        return ok('0x00200001  0 501  100 100  400 300  Demo.Target  目标');
      }
      if (file === 'xprop') return failed('', 'ENOENT');
      return failed('', null);
    });
    const backend = createDesktopBackend({
      platform: 'linux',
      commandRunner: runner,
      sessionType: 'x11',
    });
    const windows = await backend.listWindows();
    expect(windows).toHaveLength(1);
    expect(windows[0]?.minimized).toBe(false);
    expect(windows[0]?.covered).toBe(false);
    const capabilities = await backend.capabilities();
    expect(capabilities.skipped?.map((item) => item.feature)).toContain('window-state');
  });
});

describe('平台能力探测', () => {
  it('macOS 能力结果保留真实权限并默认拒绝控制', async () => {
    const runner = new FakeRunner((file) => (file === 'osascript' ? ok('12') : ok('')));
    const backend = createDesktopBackend({ platform: 'darwin', commandRunner: runner });
    const capabilities = await backend.capabilities();
    expect(capabilities.backend).toBe('macos');
    expect(capabilities.controlPolicy.approvalKey).toBe('computer.control');
    expect(capabilities.controlPolicy.defaultDecision).toBe('always-ask');
    expect(capabilities.controlPolicy.controlAllowed).toBe(false);
    expect(capabilities.controlPolicy.refusalReason).toContain('审批');
  });

  it('Linux 能力结果明确控件树不可用', async () => {
    const runner = new FakeRunner((file) => (file === 'xrandr' ? ok('eDP-1 connected primary 1920x1080+0+0') : ok('')));
    const backend = createDesktopBackend({
      platform: 'linux',
      commandRunner: runner,
      sessionType: 'x11',
    });
    const capabilities = await backend.capabilities();
    expect(capabilities.backend).toBe('linux');
    expect(capabilities.axPermission).toBe('unsupported');
    expect(capabilities.controlPolicy.controlAllowed).toBe(false);
  });
});

describe('readPngSize', () => {
  it('读取 PNG 宽高，非法数据返回 null', () => {
    expect(readPngSize(pngHeader(1280, 720))).toEqual({ width: 1280, height: 720 });
    expect(readPngSize(Buffer.alloc(8))).toBeNull();
  });
});
