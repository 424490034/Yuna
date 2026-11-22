/**
 * @jest-environment node
 */
// info Wayland 后端用例：门户探测、能力降级、wlr-randr 显示器与 grim 真实截图命令编排

import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createDesktopBackend } from '../backend';
import type { CommandResult, CommandRunner } from '../commandRunner';
import { parseWlrRandrDisplays } from '../backends/waylandParsers';
import { probeWaylandCapabilities } from '../backends/waylandProbe';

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

/** wlr-randr 输出样例 */
const WLR_RANDR = JSON.stringify([
  {
    name: 'eDP-1',
    description: '内置显示器',
    enabled: true,
    position: { x: 0, y: 0 },
    scale: 1.5,
    current_mode: { width: 1920, height: 1080 },
  },
  {
    name: 'HDMI-A-1',
    description: '外接显示器',
    enabled: true,
    position: { x: 1920, y: 0 },
    scale: 1,
    current_mode: { width: 2560, height: 1440 },
  },
  {
    name: 'DP-2',
    enabled: false,
    position: { x: 0, y: 0 },
    scale: 1,
    current_mode: { width: 1280, height: 720 },
  },
]);

/** 所有系统工具均存在时的命令路由 */
function fullRunner(
  extra?: (
    file: string,
    args: string[],
  ) => CommandResult | Promise<CommandResult | undefined> | undefined,
): FakeRunner {
  return new FakeRunner(async (file, args) => {
    const custom = await extra?.(file, args);
    if (custom) {
      return custom;
    }
    if (file === 'gdbus') {
      return ok(args.some((item) => item.includes('ScreenCast')) ? '(uint32 5,)' : '(uint32 2,)');
    }
    if (file === 'which') {
      return ok('/usr/bin/tool');
    }
    if (file === 'wlr-randr') {
      return ok(WLR_RANDR);
    }
    return failed('unexpected');
  });
}

describe('Wayland 门户探测', () => {
  it('读取 ScreenCast/RemoteDesktop 版本与工具可用性', async () => {
    const probe = await probeWaylandCapabilities(fullRunner(), { LIBEI_SOCKET: '/run/libei.sock' });
    expect(probe.portalAvailable).toBe(true);
    expect(probe.screenCastVersion).toBe(5);
    expect(probe.remoteDesktopVersion).toBe(2);
    expect(probe.gdbusAvailable).toBe(true);
    expect(probe.pipewireAvailable).toBe(true);
    expect(probe.libeiAvailable).toBe(true);
    expect(probe.grimAvailable).toBe(true);
    expect(probe.wlrRandrAvailable).toBe(true);
  });

  it('gdbus 缺失时明确标记门户不可探测', async () => {
    const runner = new FakeRunner((file) => {
      if (file === 'gdbus') {
        return failed('', 'ENOENT');
      }
      return failed('not found');
    });
    const probe = await probeWaylandCapabilities(runner, {});
    expect(probe.portalAvailable).toBe(false);
    expect(probe.gdbusAvailable).toBe(false);
    expect(probe.screenCastVersion).toBeNull();
    expect(probe.remoteDesktopVersion).toBeNull();
  });
});

describe('wlr-randr 解析', () => {
  it('只保留已启用输出并换算显示器几何', () => {
    const displays = parseWlrRandrDisplays(JSON.parse(WLR_RANDR));
    expect(displays).toHaveLength(2);
    expect(displays[0]).toMatchObject({
      id: 'eDP-1',
      primary: true,
      scaleFactor: 1.5,
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    });
    expect(displays[1]?.bounds).toEqual({ x: 1920, y: 0, width: 2560, height: 1440 });
  });

  it('非法输入返回空列表而不是伪造显示器', () => {
    expect(parseWlrRandrDisplays(null)).toEqual([]);
    expect(parseWlrRandrDisplays({})).toEqual([]);
  });
});

describe('Wayland 后端', () => {
  it('工厂在 Wayland 会话返回真实 Wayland 后端', () => {
    const backend = createDesktopBackend({
      platform: 'linux',
      sessionType: 'wayland',
      commandRunner: fullRunner(),
      env: {},
    });
    expect(backend.kind).toBe('wayland');
    expect(backend.platform).toBe('linux');
  });

  it('能力结果声明真实截图路径并明确跳过窗口/AX/输入', async () => {
    const backend = createDesktopBackend({
      platform: 'linux',
      sessionType: 'wayland',
      commandRunner: fullRunner(),
      env: { LIBEI_SOCKET: '/run/libei.sock' },
    });
    const capabilities = await backend.capabilities();
    expect(capabilities.backend).toBe('wayland');
    expect(capabilities.capturePermission).toBe('granted');
    expect(capabilities.windowPermission).toBe('unavailable');
    expect(capabilities.axPermission).toBe('unsupported');
    expect(capabilities.displayCount).toBe(2);
    expect(capabilities.controlPolicy.controlAllowed).toBe(false);
    const skipped = capabilities.skipped?.map((item) => item.feature) ?? [];
    expect(skipped).toEqual(
      expect.arrayContaining(['window-enumeration', 'ax', 'input']),
    );
    expect(capabilities.hints.join('\n')).toContain('PipeWire');
  });

  it('门户与 grim 都缺失时能力降级为不可用并给出安装提示', async () => {
    const runner = new FakeRunner((file) => {
      if (file === 'gdbus') {
        return failed('', 'ENOENT');
      }
      return failed('not found');
    });
    const backend = createDesktopBackend({
      platform: 'linux',
      sessionType: 'wayland',
      commandRunner: runner,
      env: {},
    });
    const capabilities = await backend.capabilities();
    expect(capabilities.capturePermission).toBe('unavailable');
    const skipped = capabilities.skipped?.map((item) => item.feature) ?? [];
    expect(skipped).toContain('wayland-portal');
    expect(capabilities.hints.join('\n')).toContain('gdbus');
  });

  it('读取 wlr-randr 显示器', async () => {
    const backend = createDesktopBackend({
      platform: 'linux',
      sessionType: 'wayland',
      commandRunner: fullRunner(),
      env: {},
    });
    const displays = await backend.listDisplays();
    expect(displays.map((item) => item.id)).toEqual(['eDP-1', 'HDMI-A-1']);
  });

  it('wlr-randr 缺失时显示器读取明确拒绝', async () => {
    const runner = new FakeRunner((file) => {
      if (file === 'wlr-randr') {
        return failed('', 'ENOENT');
      }
      return ok('');
    });
    const backend = createDesktopBackend({
      platform: 'linux',
      sessionType: 'wayland',
      commandRunner: runner,
      env: {},
    });
    await expect(backend.listDisplays()).rejects.toMatchObject({
      code: 'UNSUPPORTED_PLATFORM',
      hint: expect.stringContaining('wlr-randr'),
    });
  });

  it('使用 grim 按区域截图并读取真实像素尺寸', async () => {
    const runner = fullRunner(async (file, args) => {
      if (file === 'grim') {
        await fs.writeFile(args.at(-1)!, pngHeader(150, 75));
        return ok('');
      }
      return undefined;
    });
    const backend = createDesktopBackend({
      platform: 'linux',
      sessionType: 'wayland',
      commandRunner: runner,
      env: {},
    });
    const outputPath = join(tmpdir(), `yuna-wayland-capture-${Date.now()}.png`);
    const capture = await backend.capture({
      region: { x: 10, y: 20, width: 100, height: 50 },
      outputPath,
    });
    expect(capture.width).toBe(150);
    expect(capture.height).toBe(75);
    expect(capture.coordinateWidth).toBe(1920);
    expect(capture.coordinateHeight).toBe(1080);
    const call = runner.calls.find((item) => item.file === 'grim');
    expect(call?.args).toEqual(['-g', '10,20 100x50', outputPath]);
    await fs.unlink(outputPath).catch(() => undefined);
  });

  it('grim 缺失时截图明确拒绝且不返回空文件', async () => {
    const runner = new FakeRunner((file) => {
      if (file === 'grim') {
        return failed('', 'ENOENT');
      }
      if (file === 'wlr-randr') {
        return ok(WLR_RANDR);
      }
      return ok('');
    });
    const backend = createDesktopBackend({
      platform: 'linux',
      sessionType: 'wayland',
      commandRunner: runner,
      env: {},
    });
    await expect(backend.capture()).rejects.toMatchObject({
      code: 'UNSUPPORTED_PLATFORM',
      hint: expect.stringContaining('xdg-desktop-portal'),
    });
  });

  it('窗口与控件树读取明确说明 AT-SPI 未接入', async () => {
    const backend = createDesktopBackend({
      platform: 'linux',
      sessionType: 'wayland',
      commandRunner: fullRunner(),
      env: {},
    });
    await expect(backend.listWindows()).rejects.toMatchObject({
      code: 'UNSUPPORTED_PLATFORM',
      hint: expect.stringContaining('AT-SPI'),
    });
    await expect(backend.axSnapshot({ windowId: 'w1' })).rejects.toMatchObject({
      code: 'AX_UNAVAILABLE',
      hint: expect.stringContaining('AT-SPI'),
    });
  });

  it('打开应用使用 xdg-open', async () => {
    const runner = fullRunner((file) => (file === 'xdg-open' ? ok('') : undefined));
    const backend = createDesktopBackend({
      platform: 'linux',
      sessionType: 'wayland',
      commandRunner: runner,
      env: {},
    });
    const result = await backend.openApplication({ target: '/tmp/demo.txt' });
    expect(result.launched).toBe(true);
    expect(runner.calls.at(-1)).toEqual({ file: 'xdg-open', args: ['/tmp/demo.txt'] });
  });
});
