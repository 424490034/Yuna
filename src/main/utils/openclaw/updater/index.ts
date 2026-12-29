/**
 * 应用自动更新模块
 * 封装 electron-updater，提供完整的更新检查、下载、安装功能
 * 参考 YuanX 项目 electron/main/updater.ts 实现
 */
import { autoUpdater } from 'electron-updater';
import { BrowserWindow, app, session } from 'electron';
import log from 'electron-log';
import { resolveDownloadProxy } from '../../aiRuntime/core/downloadProxyStore';
import { shouldPromptForUpdate } from './updateVersionPromptCore';
import { readAutoUpdateSettings } from './autoUpdateSettings';
import {
  AUTO_UPDATE_GITHUB_REPO,
  resolveDisableDifferentialDownload,
  shouldRunStartupAutoCheck,
} from './autoUpdateSettingsCore';
import {
  cleanupInstalledUpdateInstaller,
  recordPendingInstallerCleanup,
} from './appUpdateCleanup';
import { downloadFullUpdateViaCenter } from './appUpdateDownloadTransport';

/** electron-updater 独立 session 分区名 */
const UPDATER_SESSION_PARTITION = 'electron-updater';

/** 启动自动检查延迟（毫秒）：避开首屏加载与后台初始化高峰 */
const STARTUP_CHECK_DELAY_MS = 10_000;

/** 进程内是否已安排启动自动检查（重复初始化主窗口时不再安排第二次） */
let startupCheckScheduled = false;

/** 重置启动自动检查安排标记（测试用） */
export function resetStartupAutoCheckForTests(): void {
  startupCheckScheduled = false;
}

/** 转换为 Chromium 代理绕过规则（.suffix 语义转成 *.suffix） */
function toChromiumBypassRules(rules: string[]): string {
  return rules
    .map((rule) => (rule.startsWith('.') ? `*${rule}` : rule))
    .join(',');
}

/** 把当前本地下载代理应用到自动更新 session；未解析到代理时恢复系统代理 */
async function applyDownloadProxyToUpdaterSession(): Promise<void> {
  try {
    const ses = session.fromPartition(UPDATER_SESSION_PARTITION, { cache: false });
    const proxy = resolveDownloadProxy();
    if (!proxy.enabled || !proxy.url) {
      await ses.setProxy({ mode: 'system' });
      return;
    }
    await ses.setProxy({
      mode: 'fixed_servers',
      proxyRules: proxy.url,
      proxyBypassRules: toChromiumBypassRules(proxy.noProxyRules),
    });
  } catch (error) {
    log.warn('[AppUpdater] 应用本地下载代理失败，保持系统代理', error);
  }
}

/** 更新状态类型 */
type UpdaterStatus = 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'paused' | 'downloaded' | 'error';

/** 更新状态信息接口 */
export interface UpdaterStatusInfo {
  status: UpdaterStatus;
  info?: Record<string, unknown>;
  progress?: Record<string, unknown>;
  error?: string;
}

export class AppUpdater {
  /** 主窗口引用，用于向渲染进程推送状态 */
  private _mainWindow: BrowserWindow | null = null;

  /** 当前更新状态 */
  private _status: UpdaterStatusInfo = { status: 'idle' };

  /** 状态变化监听器集合（async 窗口推送等外部消费方注册） */
  private _statusListeners = new Set<(status: UpdaterStatusInfo) => void>();

  /** 自动安装倒计时定时器 */
  private _autoInstallTimer: ReturnType<typeof setInterval> | null = null;

  /** 启动自动检查定时器 */
  private _startupCheckTimer: ReturnType<typeof setTimeout> | null = null;

  /** 自动安装倒计时剩余秒数 */
  private _autoInstallCountdown = 0;

  /** 当前更新下载任务（并发调用复用，避免重复覆盖下载器） */
  private _downloadPromise: Promise<void> | null = null;

  /** 自动安装倒计时延迟（秒） */
  private static readonly AUTO_INSTALL_DELAY_SECONDS = 5;

  constructor() {
    log.transports.file.level = 'info';
    autoUpdater.logger = log;
    /* 更新检查固定读取 Yuna 仓库的 GitHub Release，不依赖打包配置中的上传仓库 */
    autoUpdater.setFeedURL({
      provider: 'github',
      owner: AUTO_UPDATE_GITHUB_REPO.owner,
      repo: AUTO_UPDATE_GITHUB_REPO.repo,
    });

    /* 默认不自动下载，退出时自动安装 */
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;

    this._setupListeners();
  }

  /** 设置主窗口引用 */
  setMainWindow(window: BrowserWindow): void {
    this._mainWindow = window;
  }

  /** 获取当前更新状态 */
  getStatus(): UpdaterStatusInfo {
    return this._status;
  }

  /** 注册状态变化监听，返回取消订阅函数 */
  onStatusChanged(listener: (status: UpdaterStatusInfo) => void): () => void {
    this._statusListeners.add(listener);
    return () => {
      this._statusListeners.delete(listener);
    };
  }

  /** 获取当前应用版本号 */
  getCurrentVersion(): string {
    return app.getVersion();
  }

  /**
   * 安排启动时自动检查更新：仅在已打包且启用自动更新时执行一次；
   * 只检查并进入可用状态，下载仍由用户手动触发。
   */
  scheduleStartupAutoCheck(): void {
    if (startupCheckScheduled) {
      return;
    }
    const initialSettings = readAutoUpdateSettings();
    if (!shouldRunStartupAutoCheck({ settings: initialSettings, isPackaged: app.isPackaged })) {
      return;
    }
    startupCheckScheduled = true;
    this._startupCheckTimer = setTimeout(() => {
      this._startupCheckTimer = null;
      const currentSettings = readAutoUpdateSettings();
      if (!currentSettings.enabled) {
        return;
      }
      /* 用户已在延迟窗口内手动检查或进入其他状态时，不再覆盖现状 */
      if (this._status.status !== 'idle') {
        return;
      }
      void this.checkForUpdates().catch(() => {
        /* 失败已由状态事件记录，启动期不抛未处理拒绝 */
      });
    }, STARTUP_CHECK_DELAY_MS);
    this._startupCheckTimer.unref?.();
  }

  /**
   * 用户在设置里把自动检查开关从关拨到开后立即检查一次。
   * 非打包环境不查；已有可用更新、正在检查/下载或已下载完成时跳过，避免打断现有更新流程。
   */
  checkAfterAutoUpdateEnabled(): void {
    if (!app.isPackaged) {
      return;
    }
    /* 异步触发链路落定时再读一次开关，用户在途中关闭时不再发起检查 */
    if (!readAutoUpdateSettings().enabled) {
      return;
    }
    const status = this._status.status;
    if (
      status === 'checking' ||
      status === 'available' ||
      status === 'downloading' ||
      status === 'paused' ||
      status === 'downloaded'
    ) {
      return;
    }
    if (this._startupCheckTimer) {
      clearTimeout(this._startupCheckTimer);
      this._startupCheckTimer = null;
    }
    void this.checkForUpdates().catch(() => {
      /* 失败已由状态事件记录，设置保存链路不抛出未处理拒绝 */
    });
  }

  /** 注册 autoUpdater 事件监听器 */
  private _setupListeners(): void {
    /* 正在检查更新 */
    autoUpdater.on('checking-for-update', () => {
      this._updateStatus({ status: 'checking' });
    });

    /* 发现可用更新：仅当前版本与远端版本语义可比且远端严格更新时提示 */
    autoUpdater.on('update-available', (info) => {
      const remoteVersion =
        typeof info?.version === 'string' ? info.version : '';
      if (!shouldPromptForUpdate(this.getCurrentVersion(), remoteVersion)) {
        /* 同版本/降级/预发布/不可比时静默按无更新处理，不影响下载与安装 */
        this._updateStatus({ status: 'not-available' });
        return;
      }
      this._updateStatus({ status: 'available', info: info as unknown as Record<string, unknown> });
    });

    /* 没有可用更新 */
    autoUpdater.on('update-not-available', (info) => {
      this._updateStatus({ status: 'not-available', info: info as unknown as Record<string, unknown> });
    });

    /* 下载进度 */
    autoUpdater.on('download-progress', (progress) => {
      this._updateStatus({ status: 'downloading', progress: progress as unknown as Record<string, unknown> });
    });

    /* 更新下载完成 */
    autoUpdater.on('update-downloaded', () => {
      this._updateStatus({ status: 'downloaded' });

      /* 如果开启了自动下载，启动自动安装倒计时 */
      if (autoUpdater.autoDownload) {
        this._startAutoInstallCountdown();
      }
    });

    /* 更新错误 */
    autoUpdater.on('error', (error: Error) => {
      this._updateStatus({ status: 'error', error: error.message });
    });
  }

  /** 更新状态并推送到渲染进程 */
  private _updateStatus(newStatus: Partial<UpdaterStatusInfo>): void {
    this._status = {
      status: newStatus.status ?? this._status.status,
      info: newStatus.info,
      progress: newStatus.progress,
      error: newStatus.error,
    };
    this._sendToRenderer('update:status-changed', this._status);
    // info 广播给全部外部监听方（async 窗口状态推送）
    for (const listener of [...this._statusListeners]) {
      try {
        listener(this._status);
      } catch {
        /* 单个监听方异常不影响其余广播 */
      }
    }
  }

  /** 向渲染进程发送事件 */
  private _sendToRenderer(channel: string, data: unknown): void {
    if (this._mainWindow && !this._mainWindow.isDestroyed()) {
      this._mainWindow.webContents.send(channel, data);
    }
  }

  /** 检查更新 */
  async checkForUpdates(): Promise<unknown> {
    await applyDownloadProxyToUpdaterSession();
    try {
      const result = await autoUpdater.checkForUpdates();

      /* 开发模式下 autoUpdater 静默返回 null */
      if (result == null) {
        this._updateStatus({
          status: 'error',
          error: 'Update check skipped (dev mode – app is not packaged)',
        });
        return null;
      }

      /* 真实检查结果兜底：按真实当前版本与远端版本语义比较决定最终提示状态 */
      const remoteVersion =
        typeof result.updateInfo?.version === 'string' ? result.updateInfo.version : '';
      if (shouldPromptForUpdate(this.getCurrentVersion(), remoteVersion)) {
        /* 事件未触发时补正为可用状态 */
        if (this._status.status === 'checking' || this._status.status === 'idle') {
          this._updateStatus({
            status: 'available',
            info: result.updateInfo as unknown as Record<string, unknown>,
          });
        }
      } else if (
        this._status.status === 'checking' ||
        this._status.status === 'idle' ||
        this._status.status === 'available'
      ) {
        /* 同版本/降级/预发布/不可比时静默按无更新处理 */
        this._updateStatus({ status: 'not-available' });
      }

      return result.updateInfo || null;
    } catch (error) {
      this._updateStatus({ status: 'error', error: (error as Error).message || String(error) });
      throw error;
    }
  }

  /** 下载更新（同一时刻只执行一轮） */
  downloadUpdate(): Promise<void> {
    if (this._downloadPromise) return this._downloadPromise;
    const run = this._runDownloadUpdate();
    this._downloadPromise = run;
    const clear = (): void => {
      if (this._downloadPromise === run) this._downloadPromise = null;
    };
    run.then(clear, clear);
    return run;
  }

  /** 执行一轮更新下载并按最终结果上报错误 */
  private async _runDownloadUpdate(): Promise<void> {
    await applyDownloadProxyToUpdaterSession();
    /* 下载前按最新设置决定是否禁用差分下载（切换开关后无需重启） */
    const disableDifferential = resolveDisableDifferentialDownload(readAutoUpdateSettings());
    autoUpdater.disableDifferentialDownload = disableDifferential;
    try {
      if (!disableDifferential) {
        await autoUpdater.downloadUpdate();
        return;
      }
      const version =
        typeof this._status.info?.version === 'string' ? this._status.info.version : 'unknown';
      const files = await downloadFullUpdateViaCenter({
        version,
        onPaused: (progress) => {
          this._updateStatus({ status: 'paused', progress: { ...progress } });
        },
        onTaskError: (message) => {
          this._updateStatus({
            status: 'error',
            error: `下载失败：${message}。可在下载中心重试或取消该任务`,
          });
        },
      });
      if (files.length > 0) {
        try {
          await recordPendingInstallerCleanup(files, version);
        } catch (error) {
          log.warn('[AppUpdater] 登记更新安装包清理记录失败', error);
        }
      }
    } catch (error) {
      this._updateStatus({ status: 'error', error: (error as Error).message || String(error) });
      throw error;
    }
  }

  /** 安装更新并重启 */
  quitAndInstall(): void {
    log.info('[AppUpdater] quitAndInstall called');
    autoUpdater.quitAndInstall();
  }

  /** 启动自动安装倒计时 */
  private _startAutoInstallCountdown(): void {
    this._clearAutoInstallTimer();
    this._autoInstallCountdown = AppUpdater.AUTO_INSTALL_DELAY_SECONDS;
    this._sendToRenderer('update:auto-install-countdown', { seconds: this._autoInstallCountdown });

    this._autoInstallTimer = setInterval(() => {
      this._autoInstallCountdown--;
      this._sendToRenderer('update:auto-install-countdown', { seconds: this._autoInstallCountdown });

      if (this._autoInstallCountdown <= 0) {
        this._clearAutoInstallTimer();
        this.quitAndInstall();
      }
    }, 1000);
  }

  /** 取消自动安装倒计时 */
  cancelAutoInstall(): void {
    this._clearAutoInstallTimer();
    this._sendToRenderer('update:auto-install-countdown', { seconds: -1, cancelled: true });
  }

  /** 清除自动安装定时器 */
  private _clearAutoInstallTimer(): void {
    if (this._autoInstallTimer) {
      clearInterval(this._autoInstallTimer);
      this._autoInstallTimer = null;
    }
  }

  /** 设置更新频道 */
  setChannel(channel: 'stable' | 'beta' | 'dev'): void {
    autoUpdater.channel = channel;
  }

  /** 设置是否自动下载更新 */
  setAutoDownload(enable: boolean): void {
    autoUpdater.autoDownload = enable;
  }
}

/** 全局 AppUpdater 实例 */
let appUpdaterInstance: AppUpdater | null = null;

/** 获取全局 AppUpdater 实例 */
export function getAppUpdater(): AppUpdater | null {
  return appUpdaterInstance;
}

/** 创建并保存全局 AppUpdater 实例 */
export function createAppUpdater(): AppUpdater {
  appUpdaterInstance = new AppUpdater();
  void cleanupInstalledUpdateInstaller().catch((error: unknown) => {
    log.warn('[AppUpdater] 启动清理更新安装包失败', error);
  });
  return appUpdaterInstance;
}
