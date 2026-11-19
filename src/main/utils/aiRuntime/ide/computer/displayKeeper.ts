// info 平台显示常亮提供者：Windows 走 SetThreadExecutionState 子进程，macOS 走 caffeinate
// info 未接入的平台明确返回不可用原因；释放时等待进程退出，不留常亮残留进程

import { spawn, type ChildProcess } from 'node:child_process';

import { encodePowerShellCommand } from './powershell';
import { DISPLAY_HOLD_SCRIPT } from './scripts/displayHold';
import type {
  DisplayAwakeHold,
  DisplayAwakeKeeper,
  DisplayKeeperKind,
} from './displayAwake';

/** 进程工厂（便于单测注入） */
export type SpawnDisplayProcess = (
  file: string,
  args: string[],
  options: { windowsHide: boolean; stdio: ['pipe', 'pipe', 'pipe'] },
) => ChildProcess;

/** 创建选项 */
export interface CreateDisplayKeeperOptions {
  platform?: NodeJS.Platform;
  spawn?: SpawnDisplayProcess;
}

/** 平台不支持时的说明 */
function unsupportedReason(platform: NodeJS.Platform): string {
  return `当前平台 ${platform} 未接入显示常亮后端；显示休眠状态保持系统默认，不会伪造常亮。`;
}

/** 进程型断言提供者 */
class ProcessDisplayKeeper implements DisplayAwakeKeeper {
  /** 提供者种类 */
  readonly kind: DisplayKeeperKind;

  /** 不可用原因 */
  readonly reason: string | null = null;

  /** 启动命令 */
  readonly #file: string;

  /** 命令参数 */
  readonly #args: string[];

  /** 进程工厂 */
  readonly #spawn: SpawnDisplayProcess;

  /** 当前进程 */
  #child: ChildProcess | null = null;

  constructor(
    kind: DisplayKeeperKind,
    file: string,
    args: string[],
    spawnProcess: SpawnDisplayProcess,
  ) {
    this.kind = kind;
    this.#file = file;
    this.#args = args;
    this.#spawn = spawnProcess;
  }

  /** 取得断言 */
  start(): DisplayAwakeHold | null {
    if (this.#child) {
      return { stop: () => this.#stop() };
    }
    try {
      const child = this.#spawn(this.#file, this.#args, {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.#child = child;
      child.stdin?.on('error', () => undefined);
      child.stdout?.on('data', () => undefined);
      child.stderr?.on('data', () => undefined);
      child.once('exit', () => {
        if (this.#child === child) {
          this.#child = null;
        }
      });
      child.once('error', () => {
        if (this.#child === child) {
          this.#child = null;
        }
      });
      return { stop: () => this.#stop() };
    } catch {
      this.#child = null;
      return null;
    }
  }

  /** 断言进程 pid */
  pid(): number | undefined {
    return this.#child?.pid;
  }

  /** 释放断言：先请求退出，再终止 */
  #stop(): void {
    const child = this.#child;
    this.#child = null;
    if (!child) {
      return;
    }
    try {
      child.stdin?.write('release\n');
      child.stdin?.end();
    } catch {
      // info 输入已关闭说明进程正在退出，直接走终止路径
    }
    // info 退出兜底：进程未在本轮事件循环内退出时强制终止
    setTimeout(() => {
      try {
        child.kill();
      } catch {
        // info 进程已退出
      }
    }, 250).unref?.();
  }
}

/** 平台不支持提供者 */
class UnsupportedDisplayKeeper implements DisplayAwakeKeeper {
  /** 提供者种类 */
  readonly kind = 'unsupported' as const;

  /** 不可用原因 */
  readonly reason: string;

  constructor(platform: NodeJS.Platform) {
    this.reason = unsupportedReason(platform);
  }

  /** 不可用时不取得断言 */
  start(): DisplayAwakeHold | null {
    return null;
  }

  /** 不可用平台没有断言进程 */
  pid(): number | undefined {
    return undefined;
  }
}

/** 创建平台显示常亮提供者 */
export function createDisplayKeeper(
  options: CreateDisplayKeeperOptions = {},
): DisplayAwakeKeeper {
  const platform = options.platform ?? process.platform;
  const spawnProcess = options.spawn ?? (spawn as SpawnDisplayProcess);
  if (platform === 'win32') {
    return new ProcessDisplayKeeper(
      'windows',
      'powershell.exe',
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        encodePowerShellCommand(DISPLAY_HOLD_SCRIPT),
      ],
      spawnProcess,
    );
  }
  if (platform === 'darwin') {
    return new ProcessDisplayKeeper('macos', 'caffeinate', ['-d'], spawnProcess);
  }
  return new UnsupportedDisplayKeeper(platform);
}
