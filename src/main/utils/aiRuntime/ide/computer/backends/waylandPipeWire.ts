// info Wayland 门户 PipeWire 消费端：定义原生消费接口并用 gstreamer 真实拉取单帧
// info 工具或门户节点缺失时如实标记不可用，不返回伪造截图

import { promises as fs } from 'node:fs';

import { commandFailure, isMissingCommand, type CommandRunner } from '../commandRunner';
import { DesktopError } from '../errors';
import { readPngSize } from '../pngSize';

/** 门户已授权的 PipeWire 节点 */
export interface WaylandPipeWireSource {
  /** 节点 id */
  nodeId: number;
  /** 来源说明 */
  label: string;
}

/** PipeWire 消费端探测结果 */
export interface WaylandPipeWireProbe {
  /** gst-launch-1.0 是否可用 */
  gstAvailable: boolean;
  /** pipewiresrc 插件是否可用 */
  pipewireSrcAvailable: boolean;
  /** 配置的门户节点 */
  source: WaylandPipeWireSource | null;
  /** 是否可以执行原生截图 */
  available: boolean;
  /** 不可用原因 */
  reason: string | null;
}

/** PipeWire 单帧截图参数 */
export interface WaylandPipeWireCaptureSpec {
  /** 门户节点 */
  source: WaylandPipeWireSource;
  /** 输出 PNG 路径 */
  outputPath: string;
}

/** 原生消费端接口 */
export interface WaylandPipeWireConsumer {
  /** 探测消费端与门户节点 */
  probe(): Promise<WaylandPipeWireProbe>;
  /** 拉取单帧并读取真实像素尺寸 */
  capture(spec: WaylandPipeWireCaptureSpec): Promise<{ width: number; height: number }>;
}

/** 消费端选项 */
export interface GstPipeWireConsumerOptions {
  /** 命令执行器 */
  runner: CommandRunner;
  /** 环境变量 */
  env?: NodeJS.ProcessEnv;
  /** 显式节点 id，优先级高于环境变量 */
  nodeId?: number | null;
  /** 单次截图超时（毫秒） */
  timeoutMs?: number;
}

/** 门户节点环境变量名 */
export const PIPEWIRE_NODE_ENV = 'YUNA_WAYLAND_PIPEWIRE_NODE';

/** 判断命令是否存在 */
async function hasCommand(runner: CommandRunner, name: string): Promise<boolean> {
  const result = await runner.run('which', [name]);
  return result.exitCode === 0 && !result.spawnError;
}

/** 判断 gstreamer 插件是否存在 */
async function hasGstPlugin(runner: CommandRunner, plugin: string): Promise<boolean> {
  const result = await runner.run('gst-inspect-1.0', [plugin]);
  return result.exitCode === 0 && !result.spawnError;
}

/** 解析已配置的门户节点 */
export function readConfiguredSource(
  env: NodeJS.ProcessEnv,
  explicit?: number | null,
): WaylandPipeWireSource | null {
  const raw = explicit ?? Number(env[PIPEWIRE_NODE_ENV] ?? '');
  if (!Number.isInteger(raw) || raw <= 0) {
    return null;
  }
  return { nodeId: raw, label: `${PIPEWIRE_NODE_ENV}=${raw}` };
}

/** 构造 gstreamer 单帧截图参数 */
export function buildGstPipeWireArgs(nodeId: number, outputPath: string): string[] {
  return [
    '-e',
    'pipewiresrc',
    `path=${nodeId}`,
    'num-buffers=1',
    '!',
    'videoconvert',
    '!',
    'pngenc',
    '!',
    'filesink',
    `location=${outputPath}`,
  ];
}

/** 不可用提示 */
const CONSUMER_HINT =
  '请安装 gstreamer 及 pipewiresrc 插件，并通过门户授权后把节点 id 写入 YUNA_WAYLAND_PIPEWIRE_NODE；不会伪造截图。';

/** gstreamer PipeWire 原生消费端 */
export class GstPipeWireConsumer implements WaylandPipeWireConsumer {
  /** 命令执行器 */
  readonly #runner: CommandRunner;

  /** 门户节点 */
  readonly #source: WaylandPipeWireSource | null;

  /** 截图超时 */
  readonly #timeoutMs: number;

  constructor(options: GstPipeWireConsumerOptions) {
    this.#runner = options.runner;
    this.#source = readConfiguredSource(options.env ?? process.env, options.nodeId);
    this.#timeoutMs = options.timeoutMs ?? 20_000;
  }

  /** 探测消费端与节点 */
  async probe(): Promise<WaylandPipeWireProbe> {
    const [gstAvailable, pipewireSrcAvailable] = await Promise.all([
      hasCommand(this.#runner, 'gst-launch-1.0'),
      hasGstPlugin(this.#runner, 'pipewiresrc'),
    ]);
    let reason: string | null = null;
    if (!gstAvailable) {
      reason = '未找到 gst-launch-1.0，无法消费门户 PipeWire 画面';
    } else if (!pipewireSrcAvailable) {
      reason = 'gstreamer 缺少 pipewiresrc 插件，无法消费门户 PipeWire 画面';
    } else if (!this.#source) {
      reason = `未配置门户 PipeWire 节点（${PIPEWIRE_NODE_ENV}）`;
    }
    return {
      gstAvailable,
      pipewireSrcAvailable,
      source: this.#source,
      available: gstAvailable && pipewireSrcAvailable && this.#source !== null,
      reason,
    };
  }

  /** 拉取单帧并读取真实像素尺寸 */
  async capture(spec: WaylandPipeWireCaptureSpec): Promise<{ width: number; height: number }> {
    const args = buildGstPipeWireArgs(spec.source.nodeId, spec.outputPath);
    const result = await this.#runner.run('gst-launch-1.0', args, this.#timeoutMs);
    if (isMissingCommand(result)) {
      throw new DesktopError('UNSUPPORTED_PLATFORM', 'Wayland 门户截图需要 gstreamer', CONSUMER_HINT);
    }
    if (result.exitCode !== 0 || result.spawnError) {
      throw commandFailure(result, 'PipeWire 门户截图失败', CONSUMER_HINT);
    }
    const buffer = await fs.readFile(spec.outputPath);
    const size = readPngSize(buffer);
    if (!size) {
      throw new DesktopError(
        'CAPTURE_FAILED',
        'PipeWire 消费端输出不是有效 PNG',
        '请确认 gstreamer 的 pngenc 插件可用，并重新授权门户节点后截图。',
      );
    }
    return size;
  }
}
