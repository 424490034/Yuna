/**
 * 共享纹理主进程运行时：持有全局呈现器单例，提供宿主同进程控制调用、
 * 渲染层 IPC 回执接线以及窗口/GPU 生命周期清理。
 */
import { app, ipcMain } from 'electron';
import { IpcMainKey } from '../../consts';
import {
  frameForwardingReceiverAddonPath,
  sharedTextureHopAddonPath,
  sharedTextureIngressAddonPath,
} from './addonPaths';
import { loadSharedTextureIngressBindings } from './ingress';
import { DesktopSharedTexturePresenter } from './presenter';
import type { SharedTextureHostRequest, SharedTextureResetOptions } from './types';
import {
  isSharedTextureSenderAllowed,
  onSharedTextureWindowReset,
  resolveSharedTextureWindow,
} from './windows';

/** 全局呈现器单例 */
let presenter: DesktopSharedTexturePresenter | undefined;
/** 是否已完成运行时接线 */
let runtimeRegistered = false;
/** 请求超时上限（毫秒） */
const MAX_TIMEOUT_MS = 30_000;

/** 获取全局呈现器（首次访问时创建） */
export function getSharedTexturePresenter(): DesktopSharedTexturePresenter {
  if (presenter === undefined) {
    presenter = new DesktopSharedTexturePresenter(
      () => resolveSharedTextureWindow(),
      sharedTextureHopAddonPath(),
      () => loadSharedTextureIngressBindings(sharedTextureIngressAddonPath()),
    );
  }
  return presenter;
}

/** 校验并归一 Host 控制请求 */
export function parseSharedTextureHostRequest(value: unknown): SharedTextureHostRequest {
  if (typeof value !== 'object' || value === null || !('op' in value)) {
    throw new Error('无效的共享纹理控制请求');
  }
  // 请求对象
  const record = value as Record<string, unknown>;
  if (record.op === 'capabilities') {
    return { op: 'capabilities' };
  }
  if (record.op === 'adapter-luid') {
    // 请求超时毫秒数
    const timeoutMs = record.timeoutMs;
    if (typeof timeoutMs !== 'number' || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_646) {
      throw new Error('无效的共享纹理超时参数');
    }
    return { op: 'adapter-luid', timeoutMs: Math.min(timeoutMs, MAX_TIMEOUT_MS) };
  }
  throw new Error('未知的共享纹理控制操作');
}

/**
 * 宿主同进程控制调用：转发给全局呈现器，超时后拒绝。
 * @param request - 宿主控制请求
 * @param timeoutMs - 超时毫秒数
 * @returns 能力信息或适配器读数
 */
export function requestSharedTextureControl(request: unknown, timeoutMs: number): Promise<unknown> {
  // 校验后的请求
  const parsed = parseSharedTextureHostRequest(request);
  // 归一超时时间
  const deadline = Number.isFinite(timeoutMs) ? Math.min(Math.max(1, Math.floor(timeoutMs)), MAX_TIMEOUT_MS) : MAX_TIMEOUT_MS;
  // 呈现器调用
  const operation = getSharedTexturePresenter().request(parsed, { pid: process.pid });
  return new Promise<unknown>((resolve, reject) => {
    // 超时定时器
    const timer = setTimeout(() => {
      reject(new Error('共享纹理请求超时'));
    }, deadline);
    timer.unref();
    operation.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** 重置共享纹理（窗口级清理） */
export function resetSharedTextures(options?: SharedTextureResetOptions): Promise<void> {
  if (presenter === undefined) {
    return Promise.resolve();
  }
  return presenter.reset(options).catch((error: unknown) => {
    console.error('共享纹理重置失败', error);
  });
}

/** 释放共享纹理（宿主级清理） */
export function disposeSharedTextures(): Promise<void> {
  if (presenter === undefined) {
    return Promise.resolve();
  }
  return presenter.dispose().catch((error: unknown) => {
    console.error('共享纹理释放失败', error);
  });
}

/** 解析宿主侧 hop 插件路径 */
export function resolveSharedTextureHopPath(): string {
  return sharedTextureHopAddonPath();
}

/** 解析帧转发接收器插件路径 */
export function resolveDesktopFrameReceiverPath(): string {
  return frameForwardingReceiverAddonPath();
}

/** 注册渲染层回执 IPC 与生命周期清理（幂等） */
export function registerSharedTextureRuntime(): void {
  if (runtimeRegistered) {
    return;
  }
  runtimeRegistered = true;
  ipcMain.on(
    IpcMainKey.SharedTextureImported,
    (event, id: unknown, result: unknown) => {
      if (typeof id !== 'number') {
        return;
      }
      if (!isSharedTextureSenderAllowed(event.sender, event.senderFrame)) {
        return;
      }
      getSharedTexturePresenter().rendererImported(id, result);
    },
  );
  ipcMain.on(IpcMainKey.SharedTextureReleased, (event, id: unknown) => {
    if (typeof id !== 'number') {
      return;
    }
    if (!isSharedTextureSenderAllowed(event.sender, event.senderFrame)) {
      return;
    }
    getSharedTexturePresenter().rendererReleased(id);
  });
  onSharedTextureWindowReset(() => {
    void resetSharedTextures();
  });
  app.on('child-process-gone', (_event, details) => {
    // 新的 GPU 进程可能合成到其他适配器
    if (details.type === 'GPU') {
      void resetSharedTextures({ gpuProcessGone: true });
    }
  });
  app.on('will-quit', () => {
    void disposeSharedTextures();
  });
}
