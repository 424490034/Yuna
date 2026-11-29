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
import { resolveTtsProfileForEntry, resolveVoiceProfileForEntry, mergeVoiceProfile } from './voiceSettingsCore';

/**
 * 解析入口最终播放参数：既有 overrides 链（可 mock）结果为 base，再叠加音色档案合并（档案 > overrides）。
 * 显式档案 id 缺省走入口绑定；无档案/悬空档案时与 base 一致（零破坏）。
 */
function resolveTtsProfileWithVoiceProfileFor(entry?: Parameters<typeof resolveTtsProfileForEntry>[0]) {
  const base = resolveTtsProfileForEntry(entry);
  const profile = resolveVoiceProfileForEntry(entry);
  return profile ? mergeVoiceProfile(base, profile) : base;
}
import { createTtsDispatcher, type RemoteTtsEngineId, type TtsFallbackEvent } from './ttsEngines/engineDispatch';
import { createSystemTtsEngine, type SystemSpeakParams } from './ttsEngines/systemTtsEngine';
import { getActiveWavPlaybackPid } from './ttsEngines/playAudio';
import type { TtsEngine, TtsSpeakOptions } from './ttsEngines/types';
import { setProcessAudioGain } from './audioSessionGain';
import { stopPcmStream } from './pcmStreamHub';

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
  /** 预合成文本（不播放；引擎不支持时直接返回） */
  prepare(text: string, options?: TtsSegmentOptions): Promise<void>;
  /** 中断并清空队列 */
  stop(): void;
  /** 调整当前播放增益（0-1），不打断当前段 */
  setGain(gain: number): Promise<boolean>;
  /** 播放队列（只读用途） */
  readonly queue: TtsPlaybackQueue;
}

/** 朗读宿主可选依赖 */
export interface SystemTtsHostDeps {
  /** 单段失败上报（错误不阻断队列） */
  onError?: (error: unknown, text: string) => void;
  /** 预合成下一段（可选）：播放当前段期间后台准备音频，消除段间合成等待 */
  prepare?: (text: string, options?: TtsSegmentOptions) => Promise<void>;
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

/** 当前输出增益（0-1，新进程启动后沿用） */
let currentOutputGain = 1;

/** 读取当前系统朗读进程 id（无播放时返回 null） */
export function getActiveSystemTtsPid(): number | null {
  const pid = activeTtsChild?.pid;
  return typeof pid === 'number' && pid > 0 ? pid : null;
}

/** 归一化输出增益（0-1） */
function normalizeOutputGain(gain: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(gain) ? gain : 1));
}

/** 对指定进程应用当前输出增益（进程未就绪时跳过） */
function applyGainToPid(pid: number | null): void {
  if (pid === null || currentOutputGain >= 1) {
    return;
  }
  void setProcessAudioGain(pid, currentOutputGain);
}

/** 设置系统朗读/WAV 播放的输出增益（返回是否应用到活动进程） */
export async function setSystemOutputGain(gain: number): Promise<boolean> {
  currentOutputGain = normalizeOutputGain(gain);
  const pids = [getActiveSystemTtsPid(), getActiveWavPlaybackPid()].filter(
    (pid): pid is number => pid !== null,
  );
  if (pids.length === 0) {
    return false;
  }
  const results = await Promise.all(
    pids.map((pid) => setProcessAudioGain(pid, currentOutputGain)),
  );
  return results.some(Boolean);
}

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
    // info 避让状态跨段沿用：新进程启动后立即应用当前增益
    applyGainToPid(typeof child.pid === 'number' ? child.pid : null);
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

/** 系统语音执行器：按平台调用系统语音（参数由入口 profile 解析后注入） */
export const systemTtsSegmentRunner = async (
  text: string,
  params: SystemSpeakParams,
): Promise<void> => {
  const rate = clampRate(params.rate);
  const voice = params.voice;
  const volume = params.volume;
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
    if (voice) {
      env.TTS_VOICE = voice;
    }
    if (rate !== undefined) {
      env.TTS_RATE = String(rate);
    }
    if (volume !== undefined) {
      env.TTS_VOLUME = String(Math.max(0, Math.min(100, Math.round(volume))));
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
    if (voice) {
      args.push('-v', voice);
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
  if (voice) {
    args.push('-l', voice);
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

/** 进程级调度器：每段按入口 profile 选引擎（含音色档案合并），失败回退系统语音 */
const fallbackListeners = new Set<(event: TtsFallbackEvent) => void>();
const ttsDispatcher = createTtsDispatcher({
  resolveProfile: (entry) => resolveTtsProfileWithVoiceProfileFor(entry),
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

/** 预合成一段文本（不播放）：交给调度层，引擎不支持时静默跳过 */
export async function prepareTtsSegment(
  text: string,
  options?: TtsSegmentOptions,
): Promise<void> {
  await ttsDispatcher.prepare(text, options);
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
  // 当前朗读会话：新会话来临时丢弃旧会话尚未开始的片段
  let currentSessionId: string | null = null;
  // 已被新会话取代的会话：迟到的旧分片直接丢弃，避免回调旧会话
  const supersededSessions = new Set<string>();
  // 已发出的预合成任务（按文本去重，避免同一段重复预取）
  const preparing = new Map<string, Promise<void>>();
  // 当前正在播放的片段文本（预取时跳过，避免重复合成当前段）
  let currentText: string | null = null;

  /** 预合成队首片段（去重；失败静默，播放时仍有正常合成兜底） */
  const prefetchHead = (): void => {
    const prepare = deps?.prepare;
    if (!prepare) {
      return;
    }
    const head = queue.pending()[0];
    // info 正在播放的片段与已在预取的片段不再重复发起
    if (!head || head.text === currentText || preparing.has(head.text)) {
      return;
    }
    const task = prepare(head.text, head.options)
      .catch(() => undefined)
      .finally(() => {
        if (preparing.get(head.text) === task) {
          preparing.delete(head.text);
        }
      });
    preparing.set(head.text, task);
  };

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
        currentText = segment.text;
        // info 双缓冲关键点：播放当前段的同时预合成下一段，使其在播放结束时已就绪
        prefetchHead();
        /** 本段执行错误（awaitCompletion=true 时回传给调用方） */
        let segmentError: unknown;
        try {
          await runner(segment.text, segment.options);
        } catch (error) {
          segmentError = error;
          // info 单段失败不阻断后续片段，错误经钩子上报
          deps?.onError?.(error, segment.text);
        } finally {
          if (currentText === segment.text) {
            currentText = null;
          }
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
    /** 预合成一段文本（不播放）：交给调度层，引擎不支持时静默跳过 */
    prepare(text: string, options?: TtsSegmentOptions): Promise<void> {
      const trimmed = text.trim();
      if (!trimmed) {
        return Promise.resolve();
      }
      return prepareTtsSegment(trimmed, options);
    },
    speak(text: string, priority = 0, options?: TtsSegmentOptions): Promise<void> {
      const trimmed = text.trim();
      if (!trimmed) {
        return Promise.resolve();
      }
      // info 迟到的旧会话分片直接丢弃
      const sessionId = options?.sessionId;
      if (sessionId && supersededSessions.has(sessionId)) {
        return Promise.resolve();
      }
      // info 新朗读会话：丢弃旧会话尚未开始的待播片段，正在播放的片段继续播完
      if (sessionId && sessionId !== currentSessionId) {
        if (currentSessionId) {
          supersededSessions.add(currentSessionId);
        }
        currentSessionId = sessionId;
        const dropped = queue.retain(
          (segment) => segment.options?.sessionId === sessionId,
        );
        for (const segment of dropped) {
          const waiter = waiters.get(segment.id);
          waiters.delete(segment.id);
          waiter?.resolve();
        }
      }
      // info 入队参数只保留传输语义（入口 + 等待完成 + 会话标识），语音参数由入口 profile 决定
      const merged: TtsSegmentOptions = {
        ...(options?.entry ? { entry: options.entry } : {}),
        ...(options?.awaitCompletion !== undefined
          ? { awaitCompletion: options.awaitCompletion }
          : {}),
        ...(sessionId ? { sessionId } : {}),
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
      // info 每次入队都预取队首：空闲时缩短首声；播放中则让新到达的下一段立即开始合成
      prefetchHead();
      void drain();
      return done;
    },
    stop(): void {
      currentSessionId = null;
      supersededSessions.clear();
      queue.stop();
      runner.stop?.();
      // info 新一段朗读开始时同步清空渲染层连续 PCM 队列，避免上一段残留
      stopPcmStream();
      preparing.clear();
      currentText = null;
      for (const waiter of waiters.values()) {
        waiter.resolve();
      }
      waiters.clear();
    },
    setGain: (gain: number) => setSystemOutputGain(gain),
    queue,
  };
}

/** 进程级朗读宿主（失败仅记录日志，不影响调用方；语音参数按入口 profile 统一解析） */
export const systemTtsHost = createSystemTtsHost(undefined, {
  onError: (error) => {
    console.warn('[tts] 朗读失败:', error);
  },
  // info 双缓冲：手动朗读（如「朗读这条回复」）播放当前段期间预合成下一段，
  // info 消除在线/本地引擎段间「等合成」静默；引擎不支持预取时静默跳过
  prepare: (text, options) => prepareTtsSegment(text, options),
});
