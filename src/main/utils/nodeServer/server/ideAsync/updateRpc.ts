/**
 * updateRpc — IDE 自动更新 RPC（/ide/update/rpc）
 *
 * 复用宿主 AppUpdater（electron-updater），把宿主状态形状 { status, info?, progress?, error? }
 * 映射为 IDE 渲染层 AutoUpdateStatus 契约（ipcTypes.ts：{ state: ... }）。
 * 状态变化经 broadcastToYunaWindows 推送到全部 IDE 窗口（subscribeAutoUpdateStatus 消费）。
 */
import { app } from 'electron';
import * as path from 'node:path';
import type { LogicFuncProps } from '../../router';
import { broadcastToYunaWindows } from '../../../routerWin/ide/yunaAppWindow';
import { broadcastToAllWindows } from '../../utils/ipcBroadcast';
import { getAppUpdater, type AppUpdater } from '../../../openclaw/updater';
import { shouldPromptForUpdate } from '../../../openclaw/updater/updateVersionPromptCore';

/** 自动更新状态推送通道（IDE 窗口与桌面主窗口共用） */
const AUTO_UPDATE_STATUS_CHANNEL = 'yuna-shell:autoUpdateStatusChanged';

/** 渲染层 AutoUpdateStatus 契约（ipcTypes.ts 同构） */
export type IdeAutoUpdateStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'available'; info: { version: string; releaseDate?: string; releaseNotes?: string } }
  | { state: 'not-available'; reason?: 'unsupported' }
  | { state: 'downloading'; progress: { percent: number; bytesPerSecond: number; total: number; transferred: number } }
  | { state: 'paused'; progress: { percent: number; bytesPerSecond: number; total: number; transferred: number } }
  | { state: 'downloaded'; platform: string; isSigned: boolean; downloadPath?: string }
  | { state: 'error'; message: string };

/** 宿主更新状态形状（AppUpdater.getStatus 宽松读取） */
type HostUpdaterStatus = {
  status?: string;
  info?: Record<string, unknown>;
  progress?: Record<string, unknown>;
  error?: string;
};

/** 最近一次映射状态（去重推送） */
let lastPushedState = '';

/** 更新器实例（首个请求时创建；updater 依赖 app ready） */
let updater: AppUpdater | null = null;

/** 是否已挂接宿主更新状态监听（幂等） */
let statusHooked = false;

/** 获取或创建更新器实例（未打包环境返回 null） */
function ensureUpdater(): AppUpdater | null {
  if (updater) {
    return updater;
  }
  try {
    updater = getAppUpdater() ?? null;
  } catch {
    updater = null;
  }
  // info 一次性挂接宿主状态变化监听：下载进度/完成/错误实时推送到 async 窗口
  if (updater && !statusHooked) {
    statusHooked = true;
    updater.onStatusChanged(() => pushStatusIfChanged());
  }
  return updater;
}

/** 宿主状态 → IDE 契约映射（currentVersion 用于再次校验 available 是否为语义升级） */
function mapStatus(host: HostUpdaterStatus, currentVersion: string): IdeAutoUpdateStatus {
  const status = String(host.status ?? 'idle');
  const info = (host.info ?? {}) as Record<string, unknown>;
  const progress = (host.progress ?? {}) as Record<string, unknown>;
  switch (status) {
    case 'checking':
      return { state: 'checking' };
    case 'available': {
      const remoteVersion = typeof info.version === 'string' ? info.version : '';
      /* 同版本/降级/预发布/不可比时不下发可用提示，仅控制状态不影响下载与安装 */
      if (!shouldPromptForUpdate(currentVersion, remoteVersion)) {
        return { state: 'not-available' };
      }
      return {
        state: 'available',
        info: {
          version: remoteVersion,
          ...(typeof info.releaseDate === 'string' ? { releaseDate: info.releaseDate } : {}),
          ...(typeof info.releaseNotes === 'string' ? { releaseNotes: info.releaseNotes } : {}),
        },
      };
    }
    case 'downloading':
      return {
        state: 'downloading',
        progress: {
          percent: Number(progress.percent ?? 0),
          bytesPerSecond: Number(progress.bytesPerSecond ?? 0),
          total: Number(progress.total ?? 0),
          transferred: Number(progress.transferred ?? 0),
        },
      };
    case 'paused':
      return {
        state: 'paused',
        progress: {
          percent: Number(progress.percent ?? 0),
          bytesPerSecond: Number(progress.bytesPerSecond ?? 0),
          total: Number(progress.total ?? 0),
          transferred: Number(progress.transferred ?? 0),
        },
      };
    case 'downloaded':
      return {
        state: 'downloaded',
        platform: process.platform,
        isSigned: true,
        ...(typeof info.downloadPath === 'string' ? { downloadPath: info.downloadPath } : {}),
      };
    case 'error':
      return { state: 'error', message: String(host.error ?? '更新失败') };
    case 'not-available':
      return { state: 'not-available' };
    default:
      return { state: 'idle' };
  }
}

/** 读取当前映射状态（无更新器时返回 not-available） */
function currentStatus(): IdeAutoUpdateStatus {
  const instance = ensureUpdater();
  if (!instance) {
    return { state: 'not-available', reason: 'unsupported' };
  }
  return mapStatus(instance.getStatus() as HostUpdaterStatus, instance.getCurrentVersion());
}

/** 状态变化推送到 IDE 窗口与桌面窗口（去重） */
function pushStatusIfChanged(): void {
  const status = currentStatus();
  const key = JSON.stringify(status);
  if (key === lastPushedState) {
    return;
  }
  lastPushedState = key;
  broadcastToYunaWindows(AUTO_UPDATE_STATUS_CHANNEL, status);
  // info 桌面设置窗口与壁纸窗口同样订阅同一状态契约，避免各窗口重复推导更新阶段
  broadcastToAllWindows(null, AUTO_UPDATE_STATUS_CHANNEL, status);
}

/** /ide/update/rpc 入口 */
export default async function (
  props: LogicFuncProps<{ action?: string }, IdeAutoUpdateStatus & { ok: boolean; error?: string }>,
): Promise<{ ok: boolean; error?: string } & Record<string, unknown>> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  const instance = ensureUpdater();

  switch (action) {
    // info 面板初始状态查询
    case 'auto-update:get-status': {
      const status = currentStatus();
      return { ok: true, ...status } as { ok: true } & IdeAutoUpdateStatus;
    }
    // info 检查更新（dev 模式 AppUpdater 会报 skipped，映射为 error 态）
    case 'auto-update:check': {
      if (!instance) {
        return {
          ok: true,
          state: 'not-available',
          reason: 'unsupported',
        } as { ok: true; state: 'not-available'; reason: 'unsupported' };
      }
      try {
        await instance.checkForUpdates();
      } catch {
        /* 状态已由 AppUpdater 事件侧更新，此处静默 */
      }
      pushStatusIfChanged();
      const status = currentStatus();
      return { ok: true, ...status } as { ok: true } & IdeAutoUpdateStatus;
    }
    // info 下载更新
    case 'auto-update:download': {
      if (!instance) {
        return { ok: false, error: 'updater-unavailable' };
      }
      if (instance.getStatus().status !== 'available') {
        return { ok: false, error: 'update-not-ready' };
      }
      try {
        await instance.downloadUpdate();
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
    // info 退出并安装
    case 'auto-update:install': {
      if (!instance) {
        return { ok: false, error: 'updater-unavailable' };
      }
      if (instance.getStatus().status !== 'downloaded') {
        return { ok: false, error: 'update-not-ready' };
      }
      instance.quitAndInstall();
      return { ok: true };
    }
    // info 打开下载目录（downloaded 状态附带 downloadPath；缺省回落 userData）
    case 'auto-update:open-folder': {
      const status = currentStatus();
      const downloadPath =
        status.state === 'downloaded' && status.downloadPath
          ? status.downloadPath
          : app.getPath('userData');
      // info 动态 import 避免顶层依赖 shell 模块
      const { shell } = await import('electron');
      const err = await shell.openPath(path.dirname(downloadPath));
      return err ? { ok: false, error: err } : { ok: true };
    }
    default:
      return { ok: false, error: 'invalid-action' };
  }
}
