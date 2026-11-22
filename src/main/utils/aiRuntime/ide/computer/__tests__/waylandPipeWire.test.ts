/**
 * @jest-environment node
 */
// info Wayland 门户 PipeWire 消费端用例：工具探测、节点配置、gstreamer 参数与真实尺寸回读

import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createDesktopBackend } from '../backend';
import type { CommandResult, CommandRunner } from '../commandRunner';
import {
  buildGstPipeWireArgs,
  GstPipeWireConsumer,
  PIPEWIRE_NODE_ENV,
  readConfiguredSource,
} from '../backends/waylandPipeWire';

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

/** 构造 24 字节 PNG 头 */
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
    enabled: true,
    position: { x: 0, y: 0 },
    scale: 2,
    current_mode: { width: 1280, height: 720 },
  },
]);

/** 门户节点环境 */
const NODE_ENV = { [PIPEWIRE_NODE_ENV]: '42' } satisfies NodeJS.ProcessEnv;

/** 消费端可用命令路由 */
function consumerRunner(
  extra?: (file: string, args: string[]) => Promise<CommandResult | undefined> | undefined,
): FakeRunner {
  return new FakeRunner(async (file, args) => {
    const custom = await extra?.(file, args);
    if (custom) {
      return custom;
    }
    if (file === 'which') {
      return ok('/usr/bin/tool');
    }
    if (file === 'gst-inspect-1.0') {
      return ok('pipewiresrc: PipeWire source');
    }
    return failed('unexpected');
  });
}

describe('PipeWire 消费端参数与节点', () => {
  it('构造 gstreamer 单帧截图参数', () => {
    expect(buildGstPipeWireArgs(42, '/tmp/frame.png')).toEqual([
      '-e',
      'pipewiresrc',
      'path=42',
      'num-buffers=1',
      '!',
      'videoconvert',
      '!',
      'pngenc',
      '!',
      'filesink',
      'location=/tmp/frame.png',
    ]);
  });

  it('优先使用显式节点，其次环境变量，非法值返回 null', () => {
    expect(readConfiguredSource({}, 7)).toEqual({ nodeId: 7, label: `${PIPEWIRE_NODE_ENV}=7` });
    expect(readConfiguredSource(NODE_ENV)).toEqual({
      nodeId: 42,
      label: `${PIPEWIRE_NODE_ENV}=42`,
    });
    expect(readConfiguredSource({ [PIPEWIRE_NODE_ENV]: 'abc' })).toBeNull();
    expect(readConfiguredSource({ [PIPEWIRE_NODE_ENV]: '0' })).toBeNull();
  });
});

describe('gstreamer PipeWire 消费端', () => {
  it('工具与节点齐备时探测为可用', async () => {
    const consumer = new GstPipeWireConsumer({ runner: consumerRunner(), env: NODE_ENV });
    const probe = await consumer.probe();
    expect(probe.available).toBe(true);
    expect(probe.gstAvailable).toBe(true);
    expect(probe.pipewireSrcAvailable).toBe(true);
    expect(probe.source?.nodeId).toBe(42);
    expect(probe.reason).toBeNull();
  });

  it('缺少 gstreamer 或节点时明确给出原因', async () => {
    const noGst = new GstPipeWireConsumer({
      runner: new FakeRunner((file) => (file === 'which' ? failed('', 'ENOENT') : failed('x'))),
      env: NODE_ENV,
    });
    expect((await noGst.probe()).reason).toContain('gst-launch-1.0');
    const noNode = new GstPipeWireConsumer({ runner: consumerRunner(), env: {} });
    expect((await noNode.probe()).reason).toContain(PIPEWIRE_NODE_ENV);
  });

  it('拉取单帧并读取真实像素尺寸', async () => {
    const outputPath = join(tmpdir(), `yuna-pipewire-${Date.now()}.png`);
    const runner = consumerRunner(async (file, args) => {
      if (file === 'gst-launch-1.0') {
        await fs.writeFile(args.at(-1)!.replace('location=', ''), pngHeader(1920, 1080));
        return ok('');
      }
      return undefined;
    });
    const consumer = new GstPipeWireConsumer({ runner, env: NODE_ENV });
    const size = await consumer.capture({
      source: { nodeId: 42, label: 'portal' },
      outputPath,
    });
    expect(size).toEqual({ width: 1920, height: 1080 });
    expect(runner.calls.find((item) => item.file === 'gst-launch-1.0')?.args).toEqual(
      buildGstPipeWireArgs(42, outputPath),
    );
    await fs.unlink(outputPath).catch(() => undefined);
  });

  it('gstreamer 缺失时截图明确拒绝', async () => {
    const consumer = new GstPipeWireConsumer({
      runner: new FakeRunner((file) =>
        file === 'gst-launch-1.0' ? failed('', 'ENOENT') : ok(''),
      ),
      env: NODE_ENV,
    });
    await expect(
      consumer.capture({ source: { nodeId: 1, label: 'x' }, outputPath: join(tmpdir(), 'x.png') }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_PLATFORM' });
  });
});

describe('Wayland 后端接入 PipeWire', () => {
  /** 门户与消费端命令路由 */
  function backendRunner(): FakeRunner {
    return new FakeRunner(async (file, args) => {
      if (file === 'which') {
        return ok('/usr/bin/tool');
      }
      if (file === 'gst-inspect-1.0') {
        return ok('pipewiresrc');
      }
      if (file === 'wlr-randr') {
        return ok(WLR_RANDR);
      }
      if (file === 'gst-launch-1.0') {
        await fs.writeFile(args.at(-1)!.replace('location=', ''), pngHeader(1280, 720));
        return ok('');
      }
      if (file === 'grim') {
        await fs.writeFile(args.at(-1)!, pngHeader(640, 360));
        return ok('');
      }
      if (file === 'gdbus') {
        return ok('(uint32 5,)');
      }
      return failed('unexpected');
    });
  }

  it('整屏截图优先使用门户 PipeWire 消费端', async () => {
    const runner = backendRunner();
    const backend = createDesktopBackend({
      platform: 'linux',
      sessionType: 'wayland',
      commandRunner: runner,
      env: NODE_ENV,
    });
    const capture = await backend.capture();
    expect(capture.width).toBe(1280);
    expect(capture.height).toBe(720);
    expect(capture.notice).toContain('PipeWire');
    expect(runner.calls.some((item) => item.file === 'gst-launch-1.0')).toBe(true);
    expect(runner.calls.some((item) => item.file === 'grim')).toBe(false);
  });

  it('指定区域时回退 grim 并保持真实像素尺寸', async () => {
    const runner = backendRunner();
    const backend = createDesktopBackend({
      platform: 'linux',
      sessionType: 'wayland',
      commandRunner: runner,
      env: NODE_ENV,
    });
    const outputPath = join(tmpdir(), `yuna-region-${Date.now()}.png`);
    const capture = await backend.capture({
      region: { x: 10, y: 10, width: 320, height: 180 },
      outputPath,
    });
    expect(capture.width).toBe(640);
    expect(capture.height).toBe(360);
    expect(runner.calls.some((item) => item.file === 'grim')).toBe(true);
    await fs.unlink(outputPath).catch(() => undefined);
  });

  it('消费端可用时能力声明截图可用并给出 PipeWire 提示', async () => {
    const backend = createDesktopBackend({
      platform: 'linux',
      sessionType: 'wayland',
      commandRunner: backendRunner(),
      env: NODE_ENV,
    });
    const capabilities = await backend.capabilities();
    expect(capabilities.capturePermission).toBe('granted');
    expect(capabilities.hints.join('\n')).toContain('PipeWire');
  });
});
