/**
 * TTS 帧级 PCM 流桥接
 *
 * 口径：
 * - 在线合成音频块到达即写入转码器，不等整段合成完成，缩短首包时间；
 * - 转码器输出按到达顺序切成 Int16 PCM 帧推给 SSE 订阅方，保证拼接连续；
 * - 下游 SSE 背压时暂停转码器输出并等待排空，避免无界缓冲；
 * - 中断即终止 ffmpeg 子进程与合成源，已发帧不回退重播。
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { getFfmpegPath } from '../../../../node/ffmpeg';

/** PCM 流下发面（由框内中枢适配） */
export interface PcmFrameStreamSink {
  /** 开始流；返回 false 表示无订阅者 */
  start(sampleRate: number): boolean;
  /** 推送一片 Float32 采样；返回 false 表示遇到背压 */
  push(samples: Float32Array): boolean;
  /** 结束流 */
  end(): void;
  /** 立即停止并清空播放队列 */
  stop(): void;
  /** 等待下游排空（无背压立即返回） */
  awaitDrain?(): Promise<void>;
}

/** 帧级转码器（缺省 ffmpeg，测试可注入） */
export interface PcmFrameTranscoder {
  /** 写入压缩音频块；返回 false 表示输入缓冲已满 */
  write(chunk: Buffer): boolean;
  /** 结束输入 */
  end(): void;
  /** 中断子进程 */
  abort(): void;
  /** 等待输入缓冲排空 */
  drained(): Promise<void>;
  /** 等待转码完成 */
  done(): Promise<void>;
}

/** 转码器工厂：每帧回调按到达顺序触发 */
export type PcmTranscoderFactory = (
  onSamples: (samples: Float32Array) => void,
) => PcmFrameTranscoder;

/** 流桥接输入 */
export interface StreamTtsPcmInput {
  /** 合成源：把音频块按到达顺序交给回调，结束时 resolve */
  synthesize: (onChunk: (chunk: Buffer) => void) => Promise<void>;
  /** 输出订阅面 */
  sink: PcmFrameStreamSink;
  /** 转码器工厂（缺省 ffmpeg s16le） */
  createTranscoder?: PcmTranscoderFactory;
  /** 输出采样率（缺省 16000） */
  sampleRate?: number;
}

/** 流桥接结果 */
export interface StreamTtsPcmResult {
  /** 是否真正进入流式通道 */
  started: boolean;
  /** 已推送帧数 */
  frames: number;
  /** 已推送采样数 */
  samples: number;
}

/** 流桥接错误（携带已发帧数，供调用方决定是否允许回退） */
export class TtsPcmStreamError extends Error {
  /** 已推送帧数 */
  readonly framesEmitted: number;

  constructor(message: string, framesEmitted: number, cause?: unknown) {
    super(message);
    this.name = 'TtsPcmStreamError';
    this.framesEmitted = framesEmitted;
    if (cause !== undefined) {
      this.cause = cause;
    }
  }
}

/** s16le 分块解码器（处理跨块半样本） */
class S16leFrameDecoder {
  /** 未凑满一个样本的残留字节 */
  #leftover: Buffer = Buffer.alloc(0);

  /**
   * 追加一块 s16le 字节并返回完整采样。
   * @param chunk 字节块
   * @returns 解码后的采样
   */
  push(chunk: Buffer): Float32Array {
    const merged = this.#leftover.length > 0 ? Buffer.concat([this.#leftover, chunk]) : chunk;
    const count = Math.floor(merged.length / 2);
    if (count === 0) {
      this.#leftover = merged;
      return new Float32Array(0);
    }
    const samples = new Float32Array(count);
    for (let index = 0; index < count; index += 1) {
      samples[index] = merged.readInt16LE(index * 2) / 0x8000;
    }
    this.#leftover = merged.subarray(count * 2);
    return samples;
  }
}

/** 等待可写流 drain */
function waitDrain(stream: { once: (event: string, handler: () => void) => unknown }): Promise<void> {
  return new Promise<void>((resolve) => {
    stream.once('drain', () => resolve());
  });
}

/**
 * 创建缺省 ffmpeg 帧级转码器：mp3 流 → 16kHz 单声道 s16le。
 * @param onSamples 采样回调
 * @param sampleRate 输出采样率
 * @returns 转码器句柄
 */
export function createFfmpegPcmTranscoder(
  onSamples: (samples: Float32Array) => void,
  sampleRate = 16_000,
): PcmFrameTranscoder {
  const { ffmpegPath, ffmpegEnv } = getFfmpegPath();
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'mp3',
    '-i',
    'pipe:0',
    '-f',
    's16le',
    '-acodec',
    'pcm_s16le',
    '-ac',
    '1',
    '-ar',
    String(sampleRate),
    'pipe:1',
  ];
  const child = spawn(ffmpegPath, args, {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    env: ffmpegEnv,
  }) as ChildProcessWithoutNullStreams;
  const decoder = new S16leFrameDecoder();
  /** 最近错误输出（诊断） */
  let stderrTail = '';
  /** 是否已结算 */
  let settled = false;
  /** 完成结算器 */
  let resolveDone: () => void = () => undefined;
  let rejectDone: (error: Error) => void = () => undefined;
  const done = new Promise<void>((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });

  /** 只结算一次 */
  const settle = (error: Error | null): void => {
    if (settled) {
      return;
    }
    settled = true;
    if (error) {
      rejectDone(error);
    } else {
      resolveDone();
    }
  };

  // info stdin 在 ffmpeg 提前退出时会 EPIPE/ERR_STREAM_DESTROYED，需消费避免未处理异常
  child.stdin.on('error', (error) => {
    settle(new Error(`ffmpeg 输入流错误：${error.message}`));
  });
  child.stdout.on('data', (chunk: Buffer) => {
    const samples = decoder.push(chunk);
    if (samples.length > 0) {
      onSamples(samples);
    }
  });
  child.stderr.on('data', (chunk: Buffer) => {
    stderrTail = `${stderrTail}${chunk.toString('utf8')}`.slice(-4096);
  });
  child.on('error', (error) => {
    settle(new Error(`ffmpeg 启动失败：${error.message}`));
  });
  child.on('close', (code) => {
    if (code === 0) {
      settle(null);
      return;
    }
    settle(new Error(`ffmpeg 退出（code=${code ?? 'unknown'}）：${stderrTail.trim()}`));
  });
  // info 避免 done 在无人等待时触发未处理拒绝
  void done.catch(() => undefined);

  return {
    write(chunk: Buffer): boolean {
      try {
        return child.stdin.write(chunk);
      } catch (error) {
        settle(error instanceof Error ? error : new Error(String(error)));
        return false;
      }
    },
    end(): void {
      child.stdin.end();
    },
    abort(): void {
      try {
        child.kill('SIGKILL');
      } catch {
        // info 进程已退出
      }
      settle(new Error('ffmpeg 已中断'));
    },
    drained(): Promise<void> {
      if (child.stdin.writableNeedDrain === false) {
        return Promise.resolve();
      }
      // info 与完成结算竞速：子进程提前退出时不再无限等待 drain
      return Promise.race([waitDrain(child.stdin), done]);
    },
    done(): Promise<void> {
      return done;
    },
  };
}

/**
 * 把在线合成音频按块转码为 PCM 帧并推给订阅方。
 * @param input 合成源与输出面
 * @returns 推送统计
 * @throws TtsPcmStreamError 合成/转码失败；framesEmitted 供调用方判断能否安全回退
 */
export async function streamTtsAudioToPcm(
  input: StreamTtsPcmInput,
): Promise<StreamTtsPcmResult> {
  const sampleRate = input.sampleRate ?? 16_000;
  const createTranscoder = input.createTranscoder ?? createFfmpegPcmTranscoder;

  // info 帧回调串行化：保证顺序并允许等待下游排空
  let frameTail: Promise<void> = Promise.resolve();
  let frames = 0;
  let samples = 0;
  let failed = false;

  const onSamples = (frame: Float32Array): void => {
    if (failed || frame.length === 0) {
      return;
    }
    samples += frame.length;
    frames += 1;
    frameTail = frameTail
      .then(async () => {
        if (failed) {
          return;
        }
        const accepted = input.sink.push(frame);
        if (accepted === false && input.sink.awaitDrain) {
          await input.sink.awaitDrain();
        }
      })
      .catch(() => undefined);
  };

  /** 压缩块输入队列与泵 */
  const chunkQueue: Buffer[] = [];
  let pumping = false;
  /** 输入队列排空器 */
  let resolveQueueDrained: (() => void) | null = null;

  const markQueueDrained = (): void => {
    if (resolveQueueDrained) {
      const resolve = resolveQueueDrained;
      resolveQueueDrained = null;
      resolve();
    }
  };

  /** 创建转码器（失败即视为不可下沉，不启动流） */
  let transcoder: PcmFrameTranscoder;
  try {
    transcoder = createTranscoder(onSamples);
  } catch {
    return { started: false, frames: 0, samples: 0 };
  }

  if (!input.sink.start(sampleRate)) {
    transcoder.abort();
    return { started: false, frames: 0, samples: 0 };
  }

  /** 顺序写入转码器，遇到输入背压等待 drain */
  const pumpChunks = async (): Promise<void> => {
    if (pumping) {
      return;
    }
    pumping = true;
    try {
      while (chunkQueue.length > 0 && !failed) {
        const chunk = chunkQueue.shift() as Buffer;
        if (!transcoder.write(chunk)) {
          await transcoder.drained();
        }
      }
    } finally {
      pumping = false;
      if (chunkQueue.length === 0) {
        markQueueDrained();
      }
    }
  };

  const onChunk = (chunk: Buffer): void => {
    if (failed || chunk.length === 0) {
      return;
    }
    chunkQueue.push(chunk);
    void pumpChunks();
  };

  try {
    await input.synthesize(onChunk);
    // info 等待输入队列写完再收尾，避免丢尾部音频
    if (pumping || chunkQueue.length > 0) {
      await new Promise<void>((resolve) => {
        resolveQueueDrained = resolve;
        void pumpChunks();
      });
    }
    transcoder.end();
    await transcoder.done();
    await frameTail;
    input.sink.end();
    return { started: true, frames, samples };
  } catch (error) {
    failed = true;
    transcoder.abort();
    await frameTail.catch(() => undefined);
    if (frames === 0) {
      // info 未发出任何帧：允许调用方回退整段合成路径；中断中原样抛出
      throw error instanceof TtsPcmStreamError
        ? error
        : new TtsPcmStreamError('TTS 帧流启动失败', 0, error);
    }
    // info 已发帧：结束流避免回退重播造成叠加，错误交由调用方记录
    input.sink.end();
    throw new TtsPcmStreamError('TTS 帧流中断', frames, error);
  }
}
