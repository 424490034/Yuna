/**
 * WAV 文件播放器（Edge 与本地模型共用）
 *
 * 口径：
 * - Windows 走 PowerShell 的 Media.SoundPlayer，macOS 走 afplay，Linux 走 aplay；
 * - 文件路径经环境变量传入（Windows），不拼接命令；
 * - stop 终止当前播放子进程，并让等待方以 TTS_ABORTED 结束。
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { createAbortError } from './types';

/** Windows 播放脚本（路径经环境变量传入，避免引号拼接） */
const WINDOWS_PLAY_SCRIPT = [
  'Add-Type -AssemblyName System;',
  'if (-not $env:TTS_WAV_FILE) { exit 2 };',
  '$player = New-Object System.Media.SoundPlayer($env:TTS_WAV_FILE);',
  '$player.PlaySync();',
].join(' ');

/** 当前播放子进程 */
let activePlaybackChild: ChildProcess | null = null;

/** 播放期间是否被主动中断 */
let playbackAborted = false;

/** 读取当前 WAV 播放进程 id（无播放时返回 null） */
export function getActiveWavPlaybackPid(): number | null {
  const pid = activePlaybackChild?.pid;
  return typeof pid === 'number' && pid > 0 ? pid : null;
}

/** 终止当前播放子进程 */
export function stopWavPlayback(): void {
  playbackAborted = true;
  if (!activePlaybackChild) {
    return;
  }
  try {
    activePlaybackChild.kill();
  } catch {
    // info 进程已退出
  }
  activePlaybackChild = null;
}

/** 按平台构造播放命令 */
function resolvePlayCommand(filePath: string): {
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
} {
  if (process.platform === 'win32') {
    return {
      command: 'powershell.exe',
      args: ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_PLAY_SCRIPT],
      env: { ...process.env, TTS_WAV_FILE: filePath },
    };
  }
  if (process.platform === 'darwin') {
    return { command: 'afplay', args: [filePath], env: process.env };
  }
  return { command: 'aplay', args: ['-q', filePath], env: process.env };
}

/** 播放回调（首包测量用） */
export interface PlayWavOptions {
  /** 播放进程启动（第一包音频可开始下发）时回调 */
  onStart?: () => void;
}

/**
 * 播放 WAV 文件
 * @param filePath WAV 绝对路径
 * @param options 播放回调
 * @returns 播放完成后 resolve
 */
export function playWavFile(filePath: string, options: PlayWavOptions = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    playbackAborted = false;
    const { command, args, env } = resolvePlayCommand(filePath);
    let child: ChildProcess;
    try {
      child = spawn(command, args, { stdio: 'ignore', windowsHide: true, env });
    } catch (error) {
      reject(error);
      return;
    }
    activePlaybackChild = child;
    child.once('spawn', () => {
      options.onStart?.();
    });
    child.once('error', (error) => {
      if (activePlaybackChild === child) {
        activePlaybackChild = null;
      }
      reject(error);
    });
    child.once('close', (code) => {
      if (activePlaybackChild === child) {
        activePlaybackChild = null;
      }
      if (playbackAborted) {
        playbackAborted = false;
        reject(createAbortError());
        return;
      }
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`TTS 播放进程退出码 ${code ?? 'unknown'}（${command}）`));
    });
  });
}
