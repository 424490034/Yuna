/**
 * 系统语音朗读宿主（TTS）
 *
 * 口径：
 * - 复用播放队列保证串行，后到文本排队；
 * - Windows 走 PowerShell + System.Speech，macOS 走 say，Linux 走 spd-say；
 * - 文本通过 stdin 传入（Windows）或参数传入（macOS/Linux），不拼接 shell 命令。
 */

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  createTtsPlaybackQueue,
  type SpeechSegment,
  type TtsPlaybackQueue,
} from './ttsPlaybackCore';

/** 单段朗读执行器（可注入测试） */
export type TtsSegmentRunner = (text: string) => Promise<void>;

/** 朗读宿主 */
export interface SystemTtsHost {
  /** 朗读文本（返回本段播放完成） */
  speak(text: string, priority?: number): Promise<void>;
  /** 中断并清空队列 */
  stop(): void;
  /** 播放队列（只读用途） */
  readonly queue: TtsPlaybackQueue;
}

/** Windows PowerShell 朗读脚本（文本从 stdin 读取，避免命令注入） */
const WINDOWS_SPEAK_SCRIPT = [
  'Add-Type -AssemblyName System.Speech;',
  '$text = [Console]::In.ReadToEnd();',
  '$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
  '$synth.Speak($text);',
].join(' ');

/** 等待子进程结束 */
function waitForExit(command: string, args: string[], input?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: [input === undefined ? 'ignore' : 'pipe', 'ignore', 'ignore'],
      windowsHide: true,
    });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`TTS 进程退出码 ${code ?? 'unknown'}`));
      }
    });
    if (input !== undefined && child.stdin) {
      child.stdin.end(input, 'utf8');
    }
  });
}

/** 默认执行器：按平台调用系统语音 */
export const defaultTtsSegmentRunner: TtsSegmentRunner = async (text) => {
  if (process.platform === 'win32') {
    await waitForExit(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_SPEAK_SCRIPT],
      text,
    );
    return;
  }
  if (process.platform === 'darwin') {
    await waitForExit('say', [text]);
    return;
  }
  await waitForExit('spd-say', [text]);
};

/**
 * 创建朗读宿主
 *
 * @param runner 单段执行器
 * @returns 朗读宿主
 */
export function createSystemTtsHost(
  runner: TtsSegmentRunner = defaultTtsSegmentRunner,
): SystemTtsHost {
  const queue = createTtsPlaybackQueue();
  const waiters = new Map<string, () => void>();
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
        try {
          await runner(segment.text);
        } catch {
          // info 单段失败不阻断后续片段
        } finally {
          queue.end();
          waiters.get(segment.id)?.();
          waiters.delete(segment.id);
        }
      }
    } finally {
      draining = false;
    }
  };

  return {
    speak(text: string, priority = 0): Promise<void> {
      const trimmed = text.trim();
      if (!trimmed) {
        return Promise.resolve();
      }
      const segment: SpeechSegment = { id: randomUUID(), text: trimmed, priority };
      queue.enqueue(segment);
      const done = new Promise<void>((resolve) => {
        waiters.set(segment.id, resolve);
      });
      void drain();
      return done;
    },
    stop(): void {
      queue.stop();
      for (const resolve of waiters.values()) {
        resolve();
      }
      waiters.clear();
    },
    queue,
  };
}

/** 进程级朗读宿主 */
export const systemTtsHost = createSystemTtsHost();
