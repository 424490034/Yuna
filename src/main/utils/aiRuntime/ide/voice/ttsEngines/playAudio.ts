/**
 * WAV 文件播放器（Edge 与本地模型共用）
 *
 * 口径：
 * - Windows 走常驻 PowerShell 进程（stdin 逐行送路径，进程启动开销整场只付一次），
 *   彻底消除逐段新建进程带来的段间静默；macOS 走 afplay，Linux 走 aplay；
 * - 文件路径经 stdin/参数传入，不拼接 shell 命令；
 * - 播放严格串行，后到请求排队；
 * - stop 终止常驻进程并让等待方以 TTS_ABORTED 结束，下次播放自动重建；
 * - 常驻进程异常退出时，在途请求立即失败，下一次播放重建进程。
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { createAbortError } from './types';

/** Windows 常驻播放脚本（stdin 逐行接路径的 base64，START/DONE 标记用于同步） */
const WINDOWS_RESIDENT_SCRIPT = [
  'Add-Type -AssemblyName System;',
  'while ($true) {',
  '  $line = [Console]::In.ReadLine();',
  '  if ($null -eq $line) { break };',
  '  if ($line -eq "QUIT") { break };',
  // info 路径经 UTF-8 base64 传入，规避 PowerShell 5.1 控制台代码页解码（中文路径乱码根因）
  '  try { $path = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)) } catch { $path = "" };',
  '  if (-not $path) {',
  '    [Console]::Out.WriteLine("ERROR");',
  '    [Console]::Out.Flush();',
  '    continue;',
  '  }',
  '  [Console]::Out.WriteLine("START");',
  '  [Console]::Out.Flush();',
  '  try {',
  '    $player = New-Object System.Media.SoundPlayer($path);',
  '    $player.PlaySync();',
  '  } catch {',
  '    [Console]::Out.WriteLine("ERROR");',
  '    [Console]::Out.Flush();',
  '    continue;',
  '  }',
  '  [Console]::Out.WriteLine("DONE");',
  '  [Console]::Out.Flush();',
  '}',
].join(' ');

/** 常驻播放会话（Windows） */
interface ResidentPlayer {
  /** 子进程 */
  child: ChildProcess;
  /** 写入一段路径并等待播完 */
  play: (filePath: string, onStart?: () => void) => Promise<void>;
  /** 求解全部在途请求 */
  settleAll: (error: Error) => void;
  /** 结束进程 */
  dispose: () => void;
}

/** 当前正在播放的进程（增益调整与中断用） */
let activePlaybackChild: ChildProcess | null = null;

/** 播放期间是否被主动中断 */
let playbackAborted = false;

/** 当前常驻会话（Windows；其他平台为 null） */
let resident: ResidentPlayer | null = null;

/** 读取当前播放进程 id（无播放时返回 null） */
export function getActiveWavPlaybackPid(): number | null {
  const pid = activePlaybackChild?.pid;
  return typeof pid === 'number' && pid > 0 ? pid : null;
}

/** 终止当前播放进程并清理会话 */
export function stopWavPlayback(): void {
  playbackAborted = true;
  const session = resident;
  resident = null;
  if (session) {
    session.settleAll(createAbortError());
    session.dispose();
  }
  if (activePlaybackChild) {
    try {
      activePlaybackChild.kill();
    } catch {
      // info 进程已退出
    }
    activePlaybackChild = null;
  }
}

/**
 * 创建 Windows 常驻播放进程
 * @returns 常驻会话
 */
function createResidentPlayer(): ResidentPlayer {
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_RESIDENT_SCRIPT],
    { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
  );
  /** 在途请求队列（严格串行，同一时刻只有一个） */
  const queue: Array<{
    onStart?: () => void;
    resolve: () => void;
    reject: (error: Error) => void;
  }> = [];
  /** stdout 行缓冲 */
  let lineBuffer = '';
  /** 进程是否已退出 */
  let closed = false;

  /** 结算全部在途请求 */
  const settleAll = (error: Error): void => {
    for (const pending of queue.splice(0)) {
      pending.reject(error);
    }
  };

  child.stdout?.on('data', (chunk: Buffer) => {
    lineBuffer += chunk.toString('utf8');
    let index = lineBuffer.indexOf('\n');
    while (index >= 0) {
      const line = lineBuffer.slice(0, index).trim();
      lineBuffer = lineBuffer.slice(index + 1);
      const pending = queue[0];
      if (pending) {
        if (line === 'START') {
          pending.onStart?.();
        } else if (line === 'DONE' || line === 'ERROR') {
          queue.shift();
          if (line === 'DONE') {
            pending.resolve();
          } else {
            pending.reject(new Error('TTS 播放失败（文件无法播放）'));
          }
        }
      }
      index = lineBuffer.indexOf('\n');
    }
  });

  child.once('error', (error) => {
    closed = true;
    if (activePlaybackChild === child) {
      activePlaybackChild = null;
    }
    if (resident?.child === child) {
      resident = null;
    }
    settleAll(new Error(`TTS 播放进程启动失败：${error.message}`));
  });

  child.once('close', (code) => {
    closed = true;
    if (activePlaybackChild === child) {
      activePlaybackChild = null;
    }
    if (resident?.child === child) {
      resident = null;
    }
    settleAll(new Error(`TTS 播放进程退出，退出码 ${code ?? 'unknown'}`));
  });

  return {
    child,
    /** 送一段路径并等待播完 */
    play(filePath, onStart) {
      if (closed) {
        return Promise.reject(new Error('TTS 播放进程已退出'));
      }
      activePlaybackChild = child;
      return new Promise<void>((resolve, reject) => {
        queue.push({ ...(onStart ? { onStart } : {}), resolve, reject });
        try {
          // info 路径 base64 传输，避免中文/空格路径在 PowerShell 侧被代码页破坏
          child.stdin?.write(`${Buffer.from(filePath, 'utf8').toString('base64')}\n`);
        } catch (error) {
          const pending = queue.pop();
          pending?.reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },
    settleAll,
    dispose() {
      try {
        child.stdin?.write('QUIT\n');
        child.stdin?.end();
      } catch {
        // info stdin 已关闭
      }
      try {
        child.kill();
      } catch {
        // info 进程已退出
      }
    },
  };
}

/** 按平台构造单次播放命令（Windows 走常驻进程，不走此路径） */
function resolvePlayCommand(filePath: string): {
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
} {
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
 * 播放非 Windows 平台的单段音频（afplay / aplay）
 * @param filePath WAV 绝对路径
 * @param options 播放回调
 * @returns 播放完成后 resolve
 */
function playWithCommand(filePath: string, options: PlayWavOptions): Promise<void> {
  return new Promise((resolve, reject) => {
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

/**
 * 播放 WAV 文件
 * @param filePath WAV 绝对路径
 * @param options 播放回调
 * @returns 播放完成后 resolve
 */
export function playWavFile(
  filePath: string,
  options: PlayWavOptions = {},
): Promise<void> {
  // info 每次新播放复位中断标记（上一次 stop 不应影响本次播放）
  playbackAborted = false;
  if (process.platform !== 'win32') {
    return playWithCommand(filePath, options);
  }
  // info 常驻进程：整场复用同一 PowerShell，段间不再付出进程启动开销
  const session = resident ?? createResidentPlayer();
  resident = session;
  return session.play(filePath, options.onStart).catch((error: unknown) => {
    if (playbackAborted) {
      playbackAborted = false;
      throw createAbortError();
    }
    throw error instanceof Error ? error : new Error(String(error));
  });
}
