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

describe('跨平台后端选择', () => {
  it('macOS 选择真实命令后端', () => {
    const backend = createDesktopBackend({
      platform: 'darwin',
      commandRunner: new FakeRunner(() => ok('[]')),
    });
    expect(backend.kind).toBe('macos');
    expect(backend.platform).toBe('darwin');
  });

  it('Linux Wayland 会话明确拒绝并说明原因', async () => {
    const backend = createDesktopBackend({
      platform: 'linux',
      commandRunner: new FakeRunner(() => ok('')),
      sessionType: 'wayland',
    });
    expect(backend.kind).toBe('unsupported');
    const capabilities = await backend.capabilities();
    expect(capabilities.backend).toBe('unsupported');
    expect(capabilities.controlPolicy.controlAllowed).toBe(false);
    expect(capabilities.hints.join('\n')).toContain('Wayland');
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

  it('控件树读取明确拒绝并提示辅助功能授权', async () => {
    const runner = new FakeRunner(() => ok(JSON.stringify(MAC_DISPLAYS)));
    const backend = createDesktopBackend({ platform: 'darwin', commandRunner: runner });
    await expect(backend.axSnapshot({ windowId: '101' })).rejects.toMatchObject({
      code: 'AX_UNAVAILABLE',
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
    expect(capabilities.controlPolicy.refusalReason).toContain('只读');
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
