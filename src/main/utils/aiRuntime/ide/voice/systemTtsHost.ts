/**
 * 系统语音朗读宿主（TTS）
 *
 * 口径：
 * - 复用播放队列保证串行，后到文本排队；
 * - Windows 走 PowerShell + System.Speech，macOS 走 say，Linux 走 spd-say；
 * - 文本经 base64 环境变量传入（Windows）或参数传入（macOS/Linux），不拼接 shell 命令；
 * - 中断 `stop` 需同时杀掉正在朗读的子进程，避免「已停止但仍在出声」；
 * - 单段失败通过 `onError` 上报，不阻断后续片段。
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  createTtsPlaybackQueue,
  type SpeechSegment,
  type TtsPlaybackQueue,
} from './ttsPlaybackCore';
import { resolveTtsOptions } from './ttsSettingsCore';
import { resolveVoiceTtsSettings } from './voiceSettingsCore';
import { createTtsDispatcher, type RemoteTtsEngineId, type TtsFallbackEvent } from './ttsEngines/engineDispatch';
import { createSystemTtsEngine } from './ttsEngines/systemTtsEngine';
import type { TtsEngine, TtsSpeakOptions } from './ttsEngines/types';

/** 单段朗读参数（音色 / 语速） */
export type TtsSegmentOptions = TtsSpeakOptions;

/** 单段朗读执行器（可注入测试；`stop` 用于中断当前进程） */
export type TtsSegmentRunner = ((
  text: string,
  options?: TtsSegmentOptions,
) => Promise<void>) & {
  /** 杀掉当前正在朗读的进程 */
  stop?: () => void;
};

/** 朗读宿主 */
export interface SystemTtsHost {
  /** 朗读文本（返回本段播放完成） */
  speak(text: string, priority?: number, options?: TtsSegmentOptions): Promise<void>;
  /** 中断并清空队列 */
  stop(): void;
  /** 播放队列（只读用途） */
  readonly queue: TtsPlaybackQueue;
}

/** 朗读宿主可选依赖 */
export interface SystemTtsHostDeps {
  /** 单段失败上报（错误不阻断队列） */
  onError?: (error: unknown, text: string) => void;
  /** 默认参数解析钩子：未显式指定字段时按设置/环境变量补齐 */
  resolveDefaults?: () => TtsSegmentOptions;
}

/** Windows PowerShell 朗读脚本（文本经 base64 环境变量解码，绕开控制台代码页） */
const WINDOWS_SPEAK_SCRIPT = [
  'Add-Type -AssemblyName System.Speech;',
  'if (-not $env:TTS_TEXT_B64) { exit 2 };',
  'try { $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:TTS_TEXT_B64)) } catch { exit 3 };',
  '$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
  'if ($env:TTS_VOICE) { $synth.SelectVoice($env:TTS_VOICE) };',
  'if ($env:TTS_RATE) { $synth.Rate = [int]$env:TTS_RATE };',
  'if ($env:TTS_VOLUME) { $synth.Volume = [int]$env:TTS_VOLUME };',
  '$synth.Speak($text);',
].join(' ');

/** 当前正在朗读的子进程（stop 时杀掉） */
let activeTtsChild: ChildProcess | null = null;

/** 杀掉当前朗读进程 */
function killActiveTtsChild(): void {
  if (!activeTtsChild) {
    return;
  }
  try {
    activeTtsChild.kill();
  } catch {
    // info 进程已退出
  }
  activeTtsChild = null;
}

/** 等待子进程结束（不占用 stdin，避免管道超时挂起） */
function waitForExit(
  command: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: 'ignore',
      windowsHide: true,
      ...(env ? { env } : {}),
    });
    activeTtsChild = child;
    child.once('error', (error) => {
      activeTtsChild = null;
      reject(error);
    });
    child.once('close', (code) => {
      if (activeTtsChild === child) {
        activeTtsChild = null;
      }
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`TTS 进程退出码 ${code ?? 'unknown'}`));
      }
    });
  });
}

/** 归一化语速到平台可接受区间 */
function clampRate(rate: number | undefined): number | undefined {
  if (rate === undefined || !Number.isFinite(rate)) {
    return undefined;
  }
  return Math.max(-10, Math.min(10, Math.round(rate)));
}

/** 系统语音执行器：按平台调用系统语音 */
const systemTtsSegmentRunner: TtsSegmentRunner = async (text, options) => {
  const rate = clampRate(options?.rate);
  if (process.platform === 'win32') {
    // info 空文本不启动进程，避免无意义的 PowerShell 解码与退出码错误
    if (!text.trim()) {
      return;
    }
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      // info UTF-8 base64 传文本，规避 PowerShell 5.1 控制台代码页解码（中文乱码根因）
      TTS_TEXT_B64: Buffer.from(text, 'utf8').toString('base64'),
    };
    if (options?.voice) {
      env.TTS_VOICE = options.voice;
    }
    if (rate !== undefined) {
      env.TTS_RATE = String(rate);
    }
    if (options?.volume !== undefined) {
      env.TTS_VOLUME = String(
        Math.max(0, Math.min(100, Math.round(options.volume))),
      );
    }
    await waitForExit(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_SPEAK_SCRIPT],
      env,
    );
    return;
  }
  if (process.platform === 'darwin') {
    const args = ['say'];
    if (options?.voice) {
      args.push('-v', options.voice);
    }
    if (rate !== undefined) {
      args.push('-r', String(180 + rate * 20));
    }
    args.push(text);
    await waitForExit('say', args);
    return;
  }
  const args = ['spd-say'];
  if (rate !== undefined) {
    args.push('-r', String(rate * 10));
  }
  if (options?.voice) {
    args.push('-l', options.voice);
  }
  args.push(text);
  await waitForExit('spd-say', args);
};

systemTtsSegmentRunner.stop = killActiveTtsChild;

/** 按需加载 Edge / 本地引擎（避免主进程启动即加载转码与模型依赖） */
async function loadRemoteTtsEngine(engine: RemoteTtsEngineId): Promise<TtsEngine> {
  if (engine === 'edge') {
    const module = await import('./ttsEngines/edgeTtsEngine');
    return module.edgeTtsEngine;
  }
  const module = await import('./ttsEngines/localTtsEngine');
  return module.localTtsEngine;
}

/** 进程级调度器：每段按设置选引擎，失败回退系统语音 */
const fallbackListeners = new Set<(event: TtsFallbackEvent) => void>();
const ttsDispatcher = createTtsDispatcher({
  resolveSettings: () => resolveVoiceTtsSettings(),
  system: createSystemTtsEngine(systemTtsSegmentRunner),
  loadEngine: loadRemoteTtsEngine,
  warn: (message, error) => {
    console.warn(message, error);
  },
  info: (message) => {
    console.info(message);
  },
  onFallback: (event) => {
    for (const listener of fallbackListeners) {
      listener(event);
    }
  },
});

/**
 * 订阅进程级引擎回退事件（远端引擎失败回退系统语音时触发）
 *
 * @param listener 回退事件监听器
 * @returns 取消订阅函数
 */
export function subscribeTtsFallback(
  listener: (event: TtsFallbackEvent) => void,
): () => void {
  fallbackListeners.add(listener);
  return () => {
    fallbackListeners.delete(listener);
  };
}

/** 默认执行器：按设置调度引擎，在线/本地失败回退系统语音 */
export const defaultTtsSegmentRunner: TtsSegmentRunner = Object.assign(
  (text: string, options?: TtsSegmentOptions) => ttsDispatcher.run(text, options),
  { stop: () => ttsDispatcher.stop() },
);

/**
 * 创建朗读宿主
 *
 * @param runner 单段执行器
 * @param deps 可选依赖（错误上报 + 默认参数解析钩子）
 * @returns 朗读宿主
 */
export function createSystemTtsHost(
  runner: TtsSegmentRunner = defaultTtsSegmentRunner,
  deps?: SystemTtsHostDeps,
): SystemTtsHost {
  const queue = createTtsPlaybackQueue();
  /** 单段等待者（awaitCompletion=true 时失败向调用方 reject） */
  const waiters = new Map<
    string,
    { resolve: () => void; reject: (error: unknown) => void }
  >();
  let draining = false;

  const drain = async (): Promise<void> => {
    if (draining) {
      return;
    }
    draining = true;
    try {
      for (;;) {
        const segment = queue.dequeue();
        if (!segment) {
          break;
        }
        queue.begin();
        /** 本段执行错误（awaitCompletion=true 时回传给调用方） */
        let segmentError: unknown;
        try {
          await runner(segment.text, segment.options);
        } catch (error) {
          segmentError = error;
          // info 单段失败不阻断后续片段，错误经钩子上报
          deps?.onError?.(error, segment.text);
        } finally {
          queue.end();
          const waiter = waiters.get(segment.id);
          waiters.delete(segment.id);
          if (segmentError !== undefined && segment.options?.awaitCompletion) {
            waiter?.reject(segmentError);
          } else {
            waiter?.resolve();
          }
        }
      }
    } finally {
      draining = false;
    }
  };

  return {
    speak(text: string, priority = 0, options?: TtsSegmentOptions): Promise<void> {
      const trimmed = text.trim();
      if (!trimmed) {
        return Promise.resolve();
      }
      // info 参数合并：默认解析（设置项 > 环境变量）打底，显式传参逐字段覆盖
      const defaults = deps?.resolveDefaults?.() ?? {};
      const merged: TtsSegmentOptions = {
        ...(defaults.voice ? { voice: defaults.voice } : {}),
        ...(defaults.rate !== undefined ? { rate: defaults.rate } : {}),
        ...(options?.voice ? { voice: options.voice } : {}),
        ...(options?.rate !== undefined ? { rate: options.rate } : {}),
        ...(options?.volume !== undefined ? { volume: options.volume } : {}),
        ...(options?.allowSystemFallback !== undefined
          ? { allowSystemFallback: options.allowSystemFallback }
          : {}),
        ...(options?.awaitCompletion !== undefined
          ? { awaitCompletion: options.awaitCompletion }
          : {}),
      };
      const hasOptions = Object.keys(merged).length > 0;
      const segment: SpeechSegment = {
        id: randomUUID(),
        text: trimmed,
        priority,
        ...(hasOptions ? { options: merged } : {}),
      };
      queue.enqueue(segment);
      const done = new Promise<void>((resolve, reject) => {
        waiters.set(segment.id, { resolve, reject });
      });
      void drain();
      return done;
    },
    stop(): void {
      queue.stop();
      runner.stop?.();
      for (const waiter of waiters.values()) {
        waiter.resolve();
      }
      waiters.clear();
    },
    queue,
  };
}

/** 进程级朗读宿主（失败仅记录日志，不影响调用方；参数按设置/环境变量统一解析） */
export const systemTtsHost = createSystemTtsHost(undefined, {
  onError: (error) => {
    console.warn('[tts] 朗读失败:', error);
  },
  resolveDefaults: () => resolveTtsOptions(),
});
