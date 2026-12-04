/* eslint-disable @typescript-eslint/no-explicit-any */
import EventEmitter from 'node:events';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import ConfigManager, { SystemConfig, UserConfig } from './core/ConfigManager';
import Context, { ContextType } from './core/Context';
import Engine from './core/Engine';
import { dialog, session } from 'electron';
import { aria2Logger, debugLogger } from '../logger';
import EngineClient, {
  Aria2AppConfig,
  SavePreferenceConfig,
} from './core/EngineClient';
import UPnPManager from './configs/UPnPManager';
import { Aria2SettingsService } from './settings';
import type { Aria2SettingsPatch } from './settings';
import type {
  Aria2SettingsDomains,
  GeoIpSettings,
  GeoIpStatus,
  NatCapabilities,
  NatDiagnosticsBundle,
  NatDiagnosticsSnapshot,
  NatSettings,
} from './settings/types';
import { GeoIpManager } from './geoip';
import { NatDiagnosticsService } from './natDiagnostics';
import { NatDiagnosticsStore } from './natDiagnostics/persistence';
import {
  setPeerGeoLocalResolver,
  setPeerGeoRemoteAllowed,
} from './utils/peerGeo';
import { isEmpty } from 'lodash';
import EnergyManager from './core/EnergyManager';
import ProtocolManager from './core/ProtocolManager';
import SystemProxyDetector from './core/SystemProxyDetector';
import Socks5Bridge, { isSocks5ProxyUrl } from './core/Socks5Bridge';
import {
  SpeedLimitController,
  applySpeedLimitPatch,
  buildPeakEstimatePatch,
  computePeakFromSamples,
  normalizeSpeedLimitSettings,
  runSpeedTest,
  type SpeedLimitHistoryPeak,
  type SpeedLimitSettings,
  type SpeedLimitSettingsPatch,
  type SpeedLimitState,
  type SpeedTestResult,
  type TurtleState,
} from './speedLimit';
import {
  AppliedProxyPolicy,
  ProxyApplier,
  ProxyBridgeManager,
  classifyProxyFailure,
  formatProxyFailureReason,
  maskProxyCredentialsInText,
  migrateLegacyProxySettings,
  needsProxyMigration,
  normalizeProxySettings,
  resolveSystemProxy,
  splitProxyCredentials,
  validateProxyEndpoint,
  validateProxySettings,
  type AppliedProxySnapshot,
  type ElectronProxyConfig,
  type ProxyApplyReport,
  type ProxyCapabilities,
  type ProxyFailureReport,
  type ProxySettings,
  type ProxyValidationResult,
  type SystemProxyResult,
  type SystemProxySource,
} from './proxy';
import { getUserDataPath } from './utils';
import { reduceTrackerString } from './utils/tracker';
import { PROXY_SCOPES } from './shared/constants';
import {
  readTrackerSettings,
  TrackerService,
  writeTrackerSettings,
} from './tracker';
import type { TrackerProxyConfig } from './tracker';
import {
  initDownloadNoticeService,
  stopDownloadNoticeService,
} from './notice/aria2NoticeRuntime';
import { Aria2Monitor } from './monitor/Aria2Monitor';
import { broadcastToAllWindows } from '../nodeServer/utils/ipcBroadcast';
import { IpcMainKey } from '../../consts';
import type {
  Aria2MonitorTask,
  Aria2NatStatus,
  Aria2TrackerSyncState,
} from './types/monitor';
import {
  CompletedTaskStartupGuard,
  DnsFallbackController,
  EngineSupervisor,
  isSqliteCorruptionDiagnostic,
  quarantineSqliteDatabase,
  readEnginePersistenceSettings,
} from './engine';
import type {
  EngineLifecycleState,
  EnginePersistenceSettings,
} from './engine';
import { getAria2HistoryStore } from './storage/Aria2HistoryStore';
import { Aria2SegmentEngine } from '../downloadBridge/aria2SegmentEngine';
import { HttpRangeSegmentEngine } from '../downloadBridge/httpRangeSegmentEngine';
import { HybridSegmentEngine } from '../downloadBridge/hybridSegmentEngine';
import { registerMediaSegmentEngineFactory } from '../downloadBridge/mediaSegmentEngineRegistry';

// 错误类型定义
type ErrorType = {
  message: string;
};

/**
 * Aria2应用程序主类 - 代码入口点
 *
 * 这是整个Aria2下载管理系统的核心入口，负责协调和管理Aria2下载引擎的完整生命周期。
 * 该类采用模块化设计，将不同的功能职责分离到各个管理器中：
 *
 * 核心功能模块：
 * 1. 配置管理 - 管理系统和用户配置，支持运行时动态更新
 * 2. 引擎管理 - 启动/停止Aria2进程，处理生命周期事件
 * 3. 网络管理 - UPnP端口映射，使外部网络能够访问BT/DHT服务
 * 4. 电源管理 - 防止系统休眠，确保下载任务持续运行
 * 5. 协议管理 - 处理自定义协议（如磁力链接、种子文件等）
 * 6. 客户端通信 - 通过RPC与Aria2引擎进行通信
 *
 * 初始化流程：
 * 1. 建立应用上下文 → 2. 加载配置 → 3. 初始化UPnP → 4. 启动引擎 → 5. 建立RPC连接 → 6. 启动辅助服务
 *
 * 事件监听机制：
 * - 配置变更自动响应（端口变更、UPnP开关等）
 * - 优雅关闭处理（清理资源、取消端口映射）
 *
 * 使用方式：
 * 作为单例模式导出，整个应用生命周期内只有一个实例
 * 通过Aria2Application.init()启动，Aria2Application.quit()关闭
 */
class Aria2ApplicationClass {
  /** 应用上下文管理器 */
  context: Context | undefined;
  /** 配置管理器，负责系统和用户配置 */
  configManager: ConfigManager | undefined;
  /** 配置变更监听器集合 */
  configListeners: { [name: string]: () => EventEmitter } = {};
  /** Aria2下载引擎实例 */
  engine: Engine | undefined;
  /** 引擎客户端，用于与Aria2进程通信 */
  engineClient: EngineClient | undefined;
  /** UPnP端口映射管理器 */
  upnp: UPnPManager | undefined;
  /** 设置域服务 */
  settingsService: Aria2SettingsService | undefined;
  /** 本地 GeoIP 管理器 */
  geoIpManager: GeoIpManager | undefined;
  /** NAT 诊断服务 */
  natDiagnostics: NatDiagnosticsService | undefined;
  /** 电源管理器，防止系统休眠 */
  energyManager: EnergyManager | undefined;
  /** 协议管理器，处理自定义协议 */
  protocolManager: ProtocolManager | undefined;
  /** Tracker自动同步定时器 */
  trackerSyncTimer: NodeJS.Timeout | undefined;
  /** 限速控制器 */
  speedLimitController: SpeedLimitController | undefined;
  /** 限速状态事件 */
  speedLimitEvents = new EventEmitter();
  /** 系统代理检测器 */
  proxyDetector: SystemProxyDetector | undefined;
  /** 代理桥接管理器 */
  proxyBridge: ProxyBridgeManager | undefined;
  /** 代理应用器 */
  proxyApplier: ProxyApplier | undefined;
  /** 已应用代理策略 */
  appliedProxyPolicy = new AppliedProxyPolicy();
  /** 当前实际生效的代理设置 */
  activeProxySettings: ProxySettings | undefined;
  /** Tracker 抓取代理地址 */
  resolvedFetchProxyUrl = '';
  /** 代理应用进行中 */
  applyingProxySettings = false;
  /** 最近一次代理失败报告 */
  proxyFailure: ProxyFailureReport | null = null;
  /** 旧版 all-proxy 的 SOCKS5 桥接 */
  socksBridge: Socks5Bridge | undefined;
  /** 系统代理监控定时器 */
  proxyMonitorTimer: NodeJS.Timeout | undefined;
  /** RPC客户端是否可用 */
  engineClientReady = false;
  /** 引擎崩溃监督 */
  engineSupervisor: EngineSupervisor | undefined;
  /** DNS 回退控制器 */
  dnsFallbackController: DnsFallbackController | undefined;
  /** sqlite3 损坏回退是否已尝试 */
  sqliteFallbackAttempted = false;
  /** Tracker同步状态 */
  trackerSyncState: Aria2TrackerSyncState = {
    phase: 'idle',
    autoSync: true,
    intervalMs: this.getTrackerIntervalMs(),
    lastAttemptAt: 0,
    lastSyncAt: 0,
    trackerCount: 0,
    results: [],
    error: '',
  };
  /** Tracker同步进行中的任务 */
  trackerSyncInFlight: Promise<void> | undefined;
  /** Tracker 全量服务 */
  trackerService: TrackerService | undefined;
  /** 引擎客户端重试定时器 */
  engineClientRetryTimer: NodeJS.Timeout | undefined;

  constructor() {
    // 崩溃监督仅负责调度，实际重启动作由应用生命周期方法执行
    this.engineSupervisor = new EngineSupervisor({
      restart: () => this.restartEngineAfterCrash(),
      onStateChange: (state: EngineLifecycleState) => {
        aria2Logger.info('[Yuna-Aria2] engine lifecycle:', state);
      },
      onExhausted: (attempts: number) => {
        aria2Logger.error(
          '[Yuna-Aria2] engine restart attempts exhausted:',
          attempts,
        );
      },
    });
  }

  /**
   * 初始化Aria2应用程序 - 主入口方法
   *
   * 这是整个Aria2应用的启动入口，按照严格的顺序初始化各个核心组件。
   * 每个组件的初始化都依赖于前一个组件的成功建立，确保系统状态的一致性。
   *
   * 初始化顺序设计原理：
   * 1. 上下文(Context) - 建立应用运行环境的基础信息
   * 2. 配置管理器(ConfigManager) - 加载系统和用户配置，为后续组件提供配置支持
   * 3. UPnP管理器(UPnPManager) - 初始化网络端口映射服务，需要在引擎启动前完成
   * 4. 引擎(Engine) - 启动Aria2核心进程，这是整个系统的核心
   * 5. 引擎客户端(EngineClient) - 延迟建立RPC连接，确保引擎完全启动
   * 6. 电源管理器(EnergyManager) - 防止系统休眠，确保下载任务持续进行
   * 7. 协议管理器(ProtocolManager) - 注册自定义协议处理器，处理磁力链接等
   *
   * 注意：引擎客户端延迟2秒初始化是为了确保Aria2进程完全启动并监听RPC端口，
   * 避免因连接过早而导致的连接失败问题。
   */
  async init() {
    // 步骤1：建立应用上下文 - 创建运行时环境
    this.initContext();

    // 步骤2：初始化配置管理 - 加载所有配置数据
    this.initConfigManager();

    // 步骤2.0：初始化 DNS 回退与监控错误接线
    this.initDnsFallback();

    // 步骤2.0.1：初始化设置域、GeoIP 与 NAT 诊断
    this.initSettingsService();
    this.initGeoIpManager();
    this.initNatDiagnostics();

    // 步骤2.0：初始化 Tracker 全量服务 - 加载持久化状态
    this.initTrackerService();

    // 步骤2.1：监听Tracker自动同步开关
    this.watchTrackerAutoSyncChange();

    // 步骤2.2：初始化限速控制器并启动 60 秒检查
    this.initSpeedLimitController();

    // 步骤2.3：初始化代理控制器，并在引擎启动前解析下载代理
    this.initProxyController();
    await this.applyProxyBeforeEngine();

    // 步骤2.4：监听代理相关配置变更，实现即时响应
    this.watchProxyConfigChange();

    // 步骤2.5：在引擎启动前同步Tracker，确保bt-tracker参数与代理生效
    await this.syncTrackersAndUpdateConfig();

    // 步骤3：初始化网络服务 - 设置UPnP端口映射
    this.initUPnPManager();

    // 步骤4：启动核心引擎并在进程创建后建立RPC连接
    void this.startEngine()
      .then(() => this.initEngineClientWhenReady())
      .then((ready) => {
        if (!ready) {
          void this.recoverEngineReadyFailure();
          return;
        }
        // 引擎客户端建立后，启动监控、Tracker 同步、代理监控与下载通知
        void this.onEngineClientReady();
      });

    // 步骤6：启动电源管理 - 防止系统休眠
    this.initEnergyManager();

    // 步骤7：注册协议处理 - 处理自定义下载协议
    this.initProtocolManager();
  }

  /**
   * 初始化协议管理器
   * 从用户配置中获取协议设置并创建协议管理器实例
   */
  initProtocolManager() {
    const protocols = this.configManager?.getUserConfig('protocols', {
      magnet: true,
      thunder: false,
    }) as Record<string, boolean>;
    this.protocolManager = new ProtocolManager({
      protocols,
    });

    // 外部链接协议：通知渲染进程打开新建任务
    this.protocolManager.on('new-task', (url: string) => {
      broadcastToAllWindows(null, IpcMainKey.Aria2ProtocolUrl, {
        kind: 'url',
        url,
      });
    });

    // 应用内协议：通知渲染进程切换页面
    this.protocolManager.on('command', (command: string) => {
      broadcastToAllWindows(null, IpcMainKey.Aria2ProtocolUrl, {
        kind: 'command',
        command,
      });
    });
  }

  /**
   * 初始化电源管理器
   * 创建电源管理器实例，用于防止系统休眠
   */
  initEnergyManager() {
    this.energyManager = new EnergyManager();
  }

  /**
   * 监听UPnP端口变更事件
   * 当监听端口或DHT端口发生变化时，自动更新UPnP端口映射
   */
  watchUPnPPortsChange() {
    if (!this.configManager) {
      return;
    }

    const { systemConfig } = this.configManager;
    // 需要监听的端口配置键
    const watchKeys = ['listen-port', 'dht-listen-port'];

    watchKeys.forEach((key) => {
      this.configListeners[key] = (systemConfig as any).onDidChange(
        key as keyof SystemConfig,
        async (newValue: unknown, oldValue: unknown) => {
          aria2Logger.info(
            '[Yuna-Aria2] detected port change event:',
            key,
            newValue,
            oldValue,
          );
          // 检查是否启用了端口映射
          const enable =
            this.settingsService?.getNat().enabled ??
            this.configManager?.getUserConfig('enable-upnp');
          if (!enable) {
            return;
          }

          // 先取消旧端口映射，再添加新端口映射
          const promises = [
            this.upnp?.unmap(oldValue as any),
            this.upnp?.map(newValue as any),
          ];
          try {
            await Promise.allSettled(promises);
          } catch (e) {
            aria2Logger.info(
              '[Yuna-Aria2] change UPnP port mapping failed:',
              e,
            );
          }
        },
      );
    });
  }

  /**
   * 停止UPnP端口映射
   * 取消当前所有已映射的端口（BT端口和DHT端口）
   */
  async stopUPnPMapping() {
    if (!this.configManager) {
      return;
    }

    // 获取当前配置的端口
    const btPort = Number(this.configManager.getSystemConfig('listen-port'));
    const dhtPort = Number(this.configManager.getSystemConfig('dht-listen-port'));

    // 并行取消端口映射
    const promises = [this.upnp?.unmap(btPort), this.upnp?.unmap(dhtPort)];
    try {
      await Promise.allSettled(promises);
    } catch (e) {
      aria2Logger.warn('[Yuna-Aria2] stop UPnP mapping fail', e);
    }
    Aria2Monitor.reportNatChanged(this.getNatStatus());
  }

  /**
   * 监听UPnP启用状态变更事件
   * 当用户启用或禁用UPnP时，相应地启动或停止端口映射
   */
  watchUPnPEnabledChange() {
    if (!this.configManager) {
      return;
    }

    const { userConfig } = this.configManager;
    const key = 'enable-upnp';
    this.configListeners[key] = (userConfig as any).onDidChange(
      key,
      async (newValue: boolean | undefined, oldValue: boolean | undefined) => {
        aria2Logger.info(
          '[Yuna-Aria2] detected enable-upnp value change event:',
          newValue,
          oldValue,
        );
        if (newValue) {
          // 启用UPnP时开始端口映射
          this.startUPnPMapping();
        } else {
          // 禁用UPnP时停止端口映射并关闭客户端
          await this.stopUPnPMapping();
          this.upnp?.closeClient();
        }
      },
    );
  }

  /**
   * 启动UPnP端口映射
   * 为BT端口和DHT端口创建UPnP映射，使外部网络可以访问
   */
  async startUPnPMapping() {
    // 应用最新 NAT 设置，确保 TTL/网关/协议偏好生效
    const natSettings = this.settingsService?.getNat();
    if (natSettings) {
      this.applyNatSettings(natSettings);
    }
    // 获取需要映射的端口
    const btPort = Number(this.configManager?.getSystemConfig('listen-port'));
    const dhtPort = Number(
      this.configManager?.getSystemConfig('dht-listen-port'),
    );
    debugLogger.info(btPort, dhtPort);

    // 并行创建端口映射
    const promises = [this.upnp?.map(btPort), this.upnp?.map(dhtPort)];
    try {
      await Promise.allSettled(promises);
    } catch (e) {
      aria2Logger.warn(
        '[Yuna-Aria2] start UPnP mapping fail',
        (e as ErrorType).message,
      );
    }
    Aria2Monitor.reportNatChanged(this.getNatStatus());
  }

  /**
   * 初始化UPnP管理器
   * 创建UPnP管理器实例，设置监听器，并根据配置启动端口映射
   */
  initUPnPManager() {
    // 读取 NAT 域设置并应用 TTL、网关与协议偏好
    const natSettings = this.settingsService?.getNat();
    this.upnp = new UPnPManager(
      natSettings
        ? {
            ttl: natSettings.mappingTtl,
            gateway: natSettings.gateway,
            preferredProtocol: natSettings.preferredProtocol,
          }
        : undefined,
    );

    // 设置UPnP启用状态变更监听
    this.watchUPnPEnabledChange();

    // 设置端口变更监听
    this.watchUPnPPortsChange();

    // 如果用户启用了UPnP，则立即开始端口映射
    const enabled = natSettings?.enabled;
    if (!enabled) {
      return;
    }

    this.startUPnPMapping();
  }

  /**
   * 重建 NAT 端口映射
   * 供诊断与网络变化重映射复用
   */
  async remapNatPorts(): Promise<void> {
    this.applyNatSettings(this.getNatSettings());
    await this.refreshNatMapping();
  }

  /**
   * 初始化引擎客户端
   * 创建与Aria2引擎通信的RPC客户端，用于发送命令和获取状态
   */
  async initEngineClient() {
    if (!this.configManager) {
      return;
    }

    // 获取RPC连接配置
    const port = this.configManager.getSystemConfig('rpc-listen-port');
    const secret = this.configManager.getSystemConfig('rpc-secret');

    // 创建引擎客户端实例
    this.engineClient = new EngineClient({
      port,
      secret,
    });
    this.engineClientReady = false;
  }

  /**
   * 引擎客户端就绪后的启动动作
   */
  async onEngineClientReady(): Promise<void> {
    // 启动恢复必须早于监控首轮快照，避免已完成任务被重复恢复
    try {
      await this.engine?.reconcileStartup();
    } catch (error) {
      aria2Logger.warn(
        '[Yuna-Aria2] reconcile engine startup failed:',
        (error as { message?: string }).message,
      );
    }
    this.engineSupervisor?.markReady();
    this.startTrackerAutoSync();
    this.startProxyMonitor();
    void this.speedLimitController?.onEngineReady();
    void this.applyProxyOnEngineReady();
    Aria2Monitor.setRpcPort(this.getPort() ?? 0);
    if (this.engineClient) {
      Aria2Monitor.start(this.engineClient);
    }
    // 引擎恢复后重推待应用的 Tracker
    void this.trackerService?.applyPendingEngine().catch((err: unknown) => {
      aria2Logger.warn(
        '[Yuna-Aria2] apply pending trackers failed:',
        (err as { message?: string }).message,
      );
    });
    // 引擎就绪后开启全局下载通知监听
    this.startDownloadNoticeService();
    // 引擎就绪后恢复中断的 BT 存储操作
    void import('./storage/btStorageRuntime')
      .then(({ recoverBtStorageRuntime }) => recoverBtStorageRuntime())
      .catch((err: unknown) => {
        aria2Logger.warn(
          '[Yuna-Aria2] recover BT storage operations failed:',
          err instanceof Error ? err.message : String(err),
        );
      });
    // 启动时按用户偏好恢复所有任务
    if (
      this.configManager?.getUserConfig(
        'resume-all-when-app-launched',
        false,
      )
    ) {
      void this.engineClient?.resumeAllTask();
    }
  }

  /**
   * 安排引擎客户端重试
   * @param attempt 当前重试次数
   */
  scheduleEngineClientRetry(attempt: number) {
    if (attempt > 3) {
      this.engineSupervisor?.markFailed();
      return;
    }
    if (this.engineClientRetryTimer) {
      return;
    }
    this.engineClientRetryTimer = setTimeout(() => {
      this.engineClientRetryTimer = undefined;
      void this.initEngineClientWhenReady().then((ready) => {
        if (ready) {
          void this.onEngineClientReady();
          return;
        }
        this.scheduleEngineClientRetry(attempt + 1);
      });
    }, 3000);
  }

  /**
   * 清理引擎客户端重试定时器
   */
  clearEngineClientRetry() {
    if (this.engineClientRetryTimer) {
      clearTimeout(this.engineClientRetryTimer);
      this.engineClientRetryTimer = undefined;
    }
  }

  /**
   * 等待指定时间
   * @param ms 等待毫秒数
   */
  wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  /**
   * 检查RPC客户端是否可用
   */
  async checkEngineClientReady(): Promise<boolean> {
    if (!this.engineClient) {
      return false;
    }

    try {
      await this.engineClient.getVersion();
      this.engineClientReady = true;
      return true;
    } catch (err) {
      this.engineClientReady = false;
      aria2Logger.warn(
        '[Yuna-Aria2] engine client health check failed:',
        (err as { message?: string }).message,
      );
      return false;
    }
  }

  /**
   * 初始化RPC客户端并等待其可用
   */
  async initEngineClientWhenReady(): Promise<boolean> {
    await this.initEngineClient();

    for (let i = 0; i < 10; i += 1) {
      const ready = await this.checkEngineClientReady();
      if (ready) {
        return true;
      }
      await this.wait(500);
    }

    aria2Logger.warn('[Yuna-Aria2] engine client is not ready after retries');
    return false;
  }

  /**
   * 清理RPC客户端状态
   */
  clearEngineClient() {
    this.engineClient = undefined;
    this.engineClientReady = false;
  }

  /**
   * 初始化应用上下文
   * 创建应用运行时上下文管理器
   */
  initContext() {
    this.context = new Context();
  }

  /**
   * 初始化配置管理器
   * 创建配置管理器实例并重置配置监听器
   */
  initConfigManager() {
    this.configListeners = {};
    this.configManager = new ConfigManager();
    // 同步站内/系统通知双通道偏好到监控服务
    this.syncNotificationPreferences();
  }

  /**
   * 初始化设置域服务
   * 负责 NAT/GeoIP 设置的读取、校验、迁移与旧版键同步
   */
  initSettingsService() {
    if (!this.configManager) {
      return;
    }
    const configManager = this.configManager;
    this.settingsService = new Aria2SettingsService({
      getUserConfig: (key, defaultValue) =>
        configManager.getUserConfig(key, defaultValue),
      setUserConfig: (key, value) => configManager.setUserConfig(key, value),
    });
  }

  /**
   * 初始化本地 GeoIP 管理器
   * 启动时加载本地库，并把本地解析器接入节点查询
   */
  initGeoIpManager() {
    const settingsService = this.settingsService;
    if (!settingsService) {
      return;
    }
    const manager = new GeoIpManager({
      dbPath: resolve(getUserDataPath(), './aria2/geoip/geoip-db.json'),
      getSettings: () => settingsService.getGeoIp(),
      updateSettings: (patch) => settingsService.save({ geoip: patch }),
    });
    this.geoIpManager = manager;
    setPeerGeoLocalResolver((ip) => {
      const result = manager.lookup(ip);
      return result.origin === 'local'
        ? { countryCode: result.countryCode, country: result.countryCode }
        : null;
    });
    setPeerGeoRemoteAllowed(settingsService.getGeoIp().allowRemoteLookup);
    void manager.start().catch((error: unknown) => {
      aria2Logger.warn(
        '[Yuna-Aria2] init GeoIP manager failed:',
        (error as { message?: string }).message,
      );
    });
  }

  /**
   * 初始化 NAT 诊断服务
   * 自动诊断、网络变化重映射与失败原因均由该服务维护
   */
  initNatDiagnostics() {
    const settingsService = this.settingsService;
    if (!settingsService) {
      return;
    }
    const natDiagnosticsStore = new NatDiagnosticsStore(
      resolve(getUserDataPath(), './aria2/nat-diagnostics.json'),
    );
    this.natDiagnostics = new NatDiagnosticsService({
      getSettings: () => settingsService.getNat(),
      getEngine: () => ({
        btPort: Number(this.configManager?.getSystemConfig('listen-port') ?? 0),
        dhtPort: Number(
          this.configManager?.getSystemConfig('dht-listen-port') ?? 0,
        ),
        engineRunning: this.isRunning(),
      }),
      getMappingStatus: () =>
        this.upnp?.getStatus() ?? {
          clientActive: false,
          mappings: {},
          lastError: '',
          lastAttemptAt: 0,
        },
      remap: () => this.remapNatPorts(),
      onChanged: () => {
        Aria2Monitor.reportNatChanged(this.getNatStatus());
      },
      initialState: natDiagnosticsStore.load(),
      persist: (state) => natDiagnosticsStore.save(state),
    });
    this.natDiagnostics.start();
    this.watchSettingsDomainsChange();
  }

  /**
   * 监听 NAT/GeoIP 设置域变化
   * 设置变更后即时应用映射参数、诊断调度与本地库状态
   */
  watchSettingsDomainsChange() {
    const settingsService = this.settingsService;
    if (!settingsService || !this.configManager) {
      return;
    }
    let previousNat = settingsService.getNat();
    let previousGeoIp = settingsService.getGeoIp();

    const userConfig = this.configManager.userConfig as unknown as {
      onDidChange: (
        key: string,
        callback: () => void,
      ) => () => EventEmitter;
    };
    this.configListeners.nat = userConfig.onDidChange('nat', () => {
      const next = settingsService.getNat();
      this.applyNatSettings(next);
      if (previousNat.enabled !== next.enabled) {
        if (next.enabled) {
          void this.startUPnPMapping();
        } else {
          void this.stopUPnPMapping().then(() => this.upnp?.closeClient());
        }
      }
      previousNat = next;
      this.natDiagnostics?.refresh();
    });
    this.configListeners.geoip = userConfig.onDidChange('geoip', () => {
      const next = settingsService.getGeoIp();
      setPeerGeoRemoteAllowed(next.allowRemoteLookup);
      void this.geoIpManager?.onSettingsChanged(previousGeoIp, next);
      previousGeoIp = next;
    });
  }

  /**
   * 把 NAT 设置应用到 UPnP 管理器
   * @param settings NAT 设置
   */
  applyNatSettings(settings: NatSettings) {
    this.upnp?.applySettings({
      ttl: settings.mappingTtl,
      gateway: settings.gateway,
      preferredProtocol: settings.preferredProtocol,
    });
  }

  /**
   * 读取设置域快照
   * @returns 设置域快照
   */
  getSettingsDomains(): Aria2SettingsDomains {
    if (!this.settingsService) {
      throw new Error('设置域服务未初始化');
    }
    return this.settingsService.get();
  }

  /**
   * 保存设置域补丁
   * @param patch 设置补丁
   * @returns 最新快照
   */
  saveSettingsDomains(patch: Aria2SettingsPatch): Aria2SettingsDomains {
    if (!this.settingsService) {
      throw new Error('设置域服务未初始化');
    }
    const previousNat = this.settingsService.getNat();
    const previousGeoIp = this.settingsService.getGeoIp();
    const result = this.settingsService.save(patch);
    if (!result.ok) {
      throw new Error(
        result.issues.map((issue) => issue.message).join('；') ||
          '设置校验失败',
      );
    }
    if (patch.nat) {
      this.applyNatSettings(result.snapshot.nat);
      if (previousNat.enabled !== result.snapshot.nat.enabled) {
        if (result.snapshot.nat.enabled) {
          void this.startUPnPMapping();
        } else {
          void this.stopUPnPMapping().then(() => this.upnp?.closeClient());
        }
      }
      this.natDiagnostics?.refresh();
    }
    if (patch.geoip) {
      setPeerGeoRemoteAllowed(result.snapshot.geoip.allowRemoteLookup);
      void this.geoIpManager?.onSettingsChanged(
        previousGeoIp,
        result.snapshot.geoip,
      );
    }
    return result.snapshot;
  }

  /**
   * 读取 NAT 设置
   * @returns NAT 设置
   */
  getNatSettings(): NatSettings {
    return this.getSettingsDomains().nat;
  }

  /**
   * 读取 GeoIP 设置
   * @returns GeoIP 设置
   */
  getGeoIpSettings(): GeoIpSettings {
    return this.getSettingsDomains().geoip;
  }

  /**
   * 获取 NAT 能力标记
   * @returns NAT 能力
   */
  getNatCapabilities(): NatCapabilities {
    return (
      this.natDiagnostics?.getCapabilities() ?? {
        upnp: true,
        natpmp: true,
        pcp: false,
        stun: true,
        portReachability: true,
        gatewayOverride: true,
        mappingTtl: true,
        mappingTtlRange: { min: 1200, max: 7200 },
      }
    );
  }

  /**
   * 执行 NAT 诊断
   * @returns 诊断快照
   */
  async runNatDiagnostic(): Promise<NatDiagnosticsSnapshot> {
    if (!this.natDiagnostics) {
      throw new Error('NAT 诊断服务未初始化');
    }
    return this.natDiagnostics.runDiagnostic();
  }

  /**
   * 读取 NAT 诊断快照
   * @returns 诊断快照
   */
  getNatDiagnostics(): NatDiagnosticsSnapshot {
    if (!this.natDiagnostics) {
      throw new Error('NAT 诊断服务未初始化');
    }
    return this.natDiagnostics.getSnapshot();
  }

  /**
   * 导出 NAT 诊断包
   * @returns 导出内容
   */
  exportNatDiagnostics(): NatDiagnosticsBundle {
    if (!this.natDiagnostics) {
      throw new Error('NAT 诊断服务未初始化');
    }
    return this.natDiagnostics.exportBundle();
  }

  /**
   * 读取 GeoIP 状态
   * @returns GeoIP 状态
   */
  getGeoIpStatus(): GeoIpStatus {
    if (!this.geoIpManager) {
      throw new Error('GeoIP 管理器未初始化');
    }
    return this.geoIpManager.getStatus();
  }

  /**
   * 手动更新 GeoIP 数据库
   * @returns 最新状态
   */
  async updateGeoIpDatabase(): Promise<GeoIpStatus> {
    if (!this.geoIpManager) {
      throw new Error('GeoIP 管理器未初始化');
    }
    return this.geoIpManager.triggerUpdate();
  }

  /**
   * 初始化 Tracker 全量服务
   * 负责来源同步、健康探测、选择与持久化
   */
  initTrackerService() {
    const configManager = this.configManager;
    if (!configManager) {
      return;
    }
    this.trackerService = new TrackerService({
      loadSettings: () => readTrackerSettings(configManager),
      saveSettings: (settings) => writeTrackerSettings(configManager, settings),
      getProxy: (): TrackerProxyConfig => {
        const proxy = this.getProxySettings();
        return {
          enable: Boolean(this.resolvedFetchProxyUrl),
          server: this.resolvedFetchProxyUrl,
          scope: proxy.scopes.updateTrackers
            ? [PROXY_SCOPES.UPDATE_TRACKERS]
            : [],
          bypass: proxy.bypass,
        };
      },
      getStateFilePath: () =>
        resolve(getUserDataPath(), './aria2/tracker-state.json'),
      applyToEngine: async (trackers, blacklist) => {
        if (!this.engineClient) {
          throw new Error('Aria2引擎客户端未初始化');
        }
        const trackerValue = reduceTrackerString(trackers.join(','));
        const blacklistValue = blacklist.join(',');
        await this.engineClient.changeGlobalOption({
          'bt-tracker': trackerValue,
          'bt-exclude-tracker': blacklistValue,
        });
        configManager.setSystemConfig('bt-tracker', trackerValue);
        configManager.setSystemConfig('bt-exclude-tracker', blacklistValue);
        configManager.setUserConfig('last-sync-tracker-time', Date.now());
      },
      report: (state) => {
        this.trackerSyncState = state;
        Aria2Monitor.reportTrackerSync(state);
      },
    });
    void this.trackerService.init().catch((err: unknown) => {
      aria2Logger.warn(
        '[Yuna-Aria2] init tracker service failed:',
        (err as { message?: string }).message,
      );
    });
  }

  /**
   * 同步通知偏好到监控服务
   */
  private syncNotificationPreferences() {
    const configManager = this.configManager;
    if (!configManager) {
      return;
    }
    Aria2Monitor.setNotificationPreferences({
      taskNotification: Boolean(
        configManager.getUserConfig('task-notification', true),
      ),
      notifyInAppOnComplete: Boolean(
        configManager.getUserConfig('notify-in-app-on-complete', true),
      ),
      notifyInAppOnError: Boolean(
        configManager.getUserConfig('notify-in-app-on-error', true),
      ),
      notifyOnAdd: Boolean(
        configManager.getUserConfig('notify-on-add', true),
      ),
      notifyOnStart: Boolean(
        configManager.getUserConfig('notify-on-start', true),
      ),
      notifyOnComplete: Boolean(
        configManager.getUserConfig('notify-on-complete', true),
      ),
      notifyOnError: Boolean(
        configManager.getUserConfig('notify-on-error', true),
      ),
    });
    Aria2Monitor.setQuietHours({
      enabled: Boolean(
        configManager.getUserConfig('notification-quiet-hours-enabled', false),
      ),
      start: configManager.getUserConfig('notification-quiet-hours-start', '23:00'),
      end: configManager.getUserConfig('notification-quiet-hours-end', '07:00'),
    });
  }

  /**
   * 检查端口是否可用
   * @param port 端口
   * @returns 是否可用
   */
  private isPortAvailable(port: number): Promise<boolean> {
    return new Promise((resolve) => {
      const server = createServer();
      server.once('error', () => resolve(false));
      server.once('listening', () => {
        server.close(() => resolve(true));
      });
      server.listen(port, '127.0.0.1');
    });
  }

  /**
   * 确保 RPC 端口可用
   * 端口被占用时自动向后寻找空闲端口并持久化
   */
  private async ensureRpcPort(): Promise<void> {
    const current = Number(this.getPort());
    if (!Number.isFinite(current) || current <= 0) {
      return;
    }
    for (let offset = 0; offset < 20; offset += 1) {
      const port = current + offset;
      if (port > 65535) {
        break;
      }
      // eslint-disable-next-line no-await-in-loop
      const available = await this.isPortAvailable(port);
      if (available) {
        if (offset > 0) {
          aria2Logger.warn('[Yuna-Aria2] rpc port occupied, switch port:', {
            from: current,
            to: port,
          });
          this.configManager?.setSystemConfig('rpc-listen-port', port);
        }
        return;
      }
    }
    throw new Error('未找到可用的 RPC 端口');
  }

  /**
   * 启动Aria2引擎
   * 使用当前配置管理器创建Aria2引擎实例并启动进程
   * 如果启动失败，将显示错误对话框并退出应用
   */
  async startEngine(): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    if (!this.configManager) {
      return;
    }
    try {
      // 使用系统配置、用户配置与持久化设置创建引擎实例
      this.engine = new Engine({
        systemConfig: this.configManager.getSystemConfig() as SystemConfig,
        userConfig: this.configManager.getUserConfig() as UserConfig,
        persistenceSettings: this.getEnginePersistenceSettings(),
        startupGuard: this.createStartupGuard(),
      });
      // 异常退出时自动尝试恢复
      this.engine.onUnexpectedExit = () => {
        this.handleEngineCrash();
      };
      this.engineSupervisor?.markStarting();
      // 清理上次异常退出遗留的引擎进程，避免其继续占用端口与资源
      await this.engine.cleanupStaleProcess();
      // 先处理 RPC 端口占用，避免连到其他实例
      await this.ensureRpcPort();
      // 启动引擎进程
      await this.engine.start();
    } catch (err) {
      this.engineSupervisor?.markFailed();
      // 启动失败时显示错误对话框
      const { message } = err as ErrorType;
      dialog
        .showMessageBox({
          type: 'error',
          title: '系统错误',
          message: `应用启动失败: ${message}`,
        })
        .then(() => {
          // 延迟退出应用
          setTimeout(() => {
            self.quit();
          }, 100);
        });
    }
  }

  /**
   * 处理引擎异常退出
   * 由崩溃监督执行指数退避、最大重启次数与崩溃循环保护
   */
  handleEngineCrash() {
    this.engineSupervisor?.handleUnexpectedExit();
  }

  /**
   * 崩溃监督触发的实际重启
   * @returns 是否恢复就绪
   */
  private async restartEngineAfterCrash(): Promise<boolean> {
    await this.startEngine();
    const ready = await this.initEngineClientWhenReady();
    if (ready) {
      await this.onEngineClientReady();
      return true;
    }
    // sqlite3 损坏时隔离数据库并以文本会话重试一次
    if (await this.trySqliteFallback()) {
      await this.stopEngine();
      await this.startEngine();
      const retried = await this.initEngineClientWhenReady();
      if (retried) {
        await this.onEngineClientReady();
      }
      return retried;
    }
    // 由崩溃监督继续按退避策略重试，避免与客户端重试重复拉起引擎
    return false;
  }

  /**
   * 读取引擎持久化设置
   * @returns 持久化设置
   */
  getEnginePersistenceSettings(): EnginePersistenceSettings {
    return readEnginePersistenceSettings((key, defaultValue) =>
      this.configManager?.getUserConfig(key, defaultValue),
    );
  }

  /**
   * 创建已完成任务启动守卫
   * @returns 启动守卫
   */
  private createStartupGuard(): CompletedTaskStartupGuard {
    return new CompletedTaskStartupGuard({
      completedGids: () => {
        try {
          return new Set(
            getAria2HistoryStore()
              .queryTaskStates()
              .filter((state) => state.status === 'complete')
              .map((state) => state.gid),
          );
        } catch (error) {
          aria2Logger.warn(
            '[Yuna-Aria2] read completed task states failed:',
            (error as { message?: string }).message,
          );
          return new Set<string>();
        }
      },
      resumeOnStartup: () =>
        Boolean(
          this.configManager?.getUserConfig(
            'resume-all-when-app-launched',
            false,
          ),
        ),
      rpc: {
        tellStatus: async (gid) => {
          const task = (await this.engineClient?.fetchTaskItem({
            gid,
            keys: ['status'],
          })) as { status?: string } | undefined;
          return task?.status ?? null;
        },
        forceRemove: async (gid) => {
          await this.engineClient?.forceRemoveTask({ gid });
        },
        unpause: async (gid) => {
          await this.engineClient?.resumeTask({ gid });
        },
        changeGlobalOption: async (options) => {
          await this.engineClient?.changeGlobalOption(options);
        },
      },
      removeResult: async (gid) => {
        await this.engineClient?.removeTaskResult(gid);
      },
    });
  }

  /**
   * 初始化 DNS 回退
   * 监控任务失败后由引擎侧判断是否切换系统解析器
   */
  private initDnsFallback() {
    this.dnsFallbackController = new DnsFallbackController({
      getAsyncDns: () => {
        const value = this.configManager?.getSystemConfig('async-dns');
        return value === undefined ? true : Boolean(value);
      },
      applyAsyncDns: async (enabled) => {
        await this.engineClient?.changeGlobalOption({
          'async-dns': String(enabled),
        });
        this.configManager?.setSystemConfig('async-dns', enabled);
      },
      recordEvent: (input) => {
        const record = getAria2HistoryStore().insertNotification({
          sourceKey: input.sourceKey,
          category: 'engine',
          severity: 'info',
          title: input.title,
          body: input.body,
          gid: input.gid,
          createTime: Date.now(),
        });
        // 仅刷新站内通知事件，不直接触发系统通知
        if (record) {
          Aria2Monitor.notifyNotificationsChanged();
        }
      },
      log: {
        info: (message, detail) =>
          aria2Logger.info(`[Yuna-Aria2] ${message}`, detail),
        warn: (message, detail) =>
          aria2Logger.warn(`[Yuna-Aria2] ${message}`, detail),
      },
    });
    Aria2Monitor.setTaskErrorHandler((task: Aria2MonitorTask) => {
      const proxyActive =
        Boolean(this.appliedProxyPolicy.snapshot()?.downloadProxy) ||
        this.getProxySettings().enabled;
      const failure = classifyProxyFailure(task.errorMessage);
      if (proxyActive && failure.kind !== 'unknown') {
        this.proxyFailure = {
          reason: maskProxyCredentialsInText(task.errorMessage).slice(0, 300),
          hint: failure.hint,
          recoverable: true,
          at: Date.now(),
        };
      }
      void this.dnsFallbackController?.handleTaskError({
        gid: task.gid,
        name: task.name,
        errorMessage: task.errorMessage,
      });
    });
  }

  /**
   * 处理引擎就绪失败
   * sqlite3 损坏时隔离数据库并重试，否则按既有策略重试 RPC
   */
  private async recoverEngineReadyFailure(): Promise<void> {
    if (await this.trySqliteFallback()) {
      await this.stopEngine();
      await this.startEngine();
      const ready = await this.initEngineClientWhenReady();
      if (ready) {
        await this.onEngineClientReady();
        return;
      }
    }
    this.scheduleEngineClientRetry(1);
  }

  /**
   * 尝试隔离损坏的 sqlite3 数据库并回退文本会话
   * @returns 是否已执行回退
   */
  private async trySqliteFallback(): Promise<boolean> {
    if (this.sqliteFallbackAttempted || !this.engine || !this.configManager) {
      return false;
    }
    const capabilities = this.engine.getCapabilities();
    const settings = this.getEnginePersistenceSettings();
    if (!capabilities.hasSqlitePersistence || !settings.sqlite3Persistence) {
      return false;
    }
    const diagnostic = `${this.engine.getLastStartError()}\n${this.engine.getRecentStderr()}`;
    if (!isSqliteCorruptionDiagnostic(diagnostic)) {
      return false;
    }

    this.sqliteFallbackAttempted = true;
    try {
      const result = await quarantineSqliteDatabase(
        this.engine.getSqliteDbPath(),
      );
      aria2Logger.warn(
        '[Yuna-Aria2] corrupt sqlite database quarantined, fallback to text session:',
        result,
      );
    } catch (error) {
      aria2Logger.warn(
        '[Yuna-Aria2] quarantine sqlite database failed:',
        (error as { message?: string }).message,
      );
    }
    this.configManager.setUserConfig('engine-sqlite3-persistence', false);
    this.engine.setPersistenceSettings({
      ...settings,
      sqlite3Persistence: false,
    });
    return true;
  }

  /**
   * 停止Aria2引擎
   * 通过RPC客户端发送关闭命令，然后停止引擎进程
   */
  async stopEngine() {
    aria2Logger.info('[Yuna-Aria2] stopEngine===>');
    // 先停止监控，避免将主动停止误报为异常通知
    Aria2Monitor.stop();
    // 停止崩溃监督，防止主动关闭后再次自动重启
    this.engineSupervisor?.markStopped();
    this.clearEngineClientRetry();
    const currentProcess = this.engine?.instance;
    const waitForClose = currentProcess
      ? new Promise<void>((resolve) => {
          let done = false;
          const finish = () => {
            if (done) {
              return;
            }
            done = true;
            resolve();
          };
          currentProcess.once('close', finish);
          currentProcess.once('exit', finish);
          setTimeout(finish, 2000);
        })
      : Promise.resolve();
    try {
      // 通过RPC客户端强制关闭Aria2进程
      await this.engineClient?.shutdown({ force: true });
      this.engine?.stop();
      await waitForClose;
    } catch (err) {
      aria2Logger.warn(
        '[Yuna-Aria2] shutdown engine fail: ',
        (err as ErrorType).message,
      );
      this.engine?.stop();
      await waitForClose;
    } finally {
      // 关闭全局下载通知监听
      stopDownloadNoticeService();
      this.clearEngineClient();
      // 关闭Tracker自动同步
      this.stopTrackerAutoSync();
      // 关闭系统代理监控
      this.stopProxyMonitor();
    }
  }

  /**
   * 关闭UPnP管理器
   * 如果启用了UPnP，先停止端口映射，然后关闭UPnP客户端
   */
  async shutdownUPnPManager() {
    const enable =
      this.settingsService?.getNat().enabled ??
      this.configManager?.getUserConfig('enable-upnp');
    if (enable) {
      // 停止所有端口映射
      await this.stopUPnPMapping();
    }

    // 关闭UPnP客户端
    this.upnp?.closeClient();
  }

  /**
   * 停止应用程序
   * 并行停止引擎和UPnP管理器
   * @returns Promise数组，用于后续的Promise.allSettled处理
   */
  stop() {
    try {
      // 并行停止引擎和UPnP管理器
      const promises = [this.stopEngine(), this.shutdownUPnPManager()];

      return promises;
    } catch (err: unknown) {
      aria2Logger.warn('[Yuna-Aria2] stop error: ', (err as ErrorType).message);
      return [];
    }
  }

  /**
   * 等待所有停止操作完成
   * 使用Promise.allSettled确保所有停止操作都能完成，即使某些操作失败
   */
  async stopAllSettled() {
    this.stopSpeedLimit();
    this.natDiagnostics?.stop();
    this.geoIpManager?.stop();
    await Promise.allSettled([
      ...this.stop(),
      this.stopSocksBridge(),
      this.proxyBridge?.close() ?? Promise.resolve(),
    ]);
  }

  /**
   * 退出应用程序
   * 等待所有组件完全停止后退出
   */
  async quit() {
    try {
      await this.engineClient?.saveSession();
    } catch (err) {
      aria2Logger.warn(
        '[Yuna-Aria2] save session before quit failed:',
        (err as ErrorType).message,
      );
    }
    await this.stopAllSettled();
    // 释放监控与历史数据库资源
    Aria2Monitor.dispose();
    // 释放存储操作运行时
    void import('./storage/btStorageRuntime')
      .then(({ disposeBtStorageRuntime }) => disposeBtStorageRuntime())
      .catch(() => undefined);
  }

  /**
   * 检查引擎是否正在运行
   * @returns 引擎是否正在运行
   */
  isRunning(): boolean {
    const instance = this.engine?.instance;
    if (!instance || !instance.pid) {
      return false;
    }

    return this.engine?.isRunning(instance.pid) ?? false;
  }

  /**
   * 获取引擎进程ID
   * @returns 引擎进程ID，如果引擎未运行则返回undefined
   */
  getPid(): number | undefined {
    return this.engine?.instance?.pid;
  }

  /**
   * 获取引擎RPC端口
   * @returns 引擎RPC端口，如果配置管理器未初始化则返回undefined
   */
  getPort(): number | undefined {
    return this.configManager?.getSystemConfig(
      'rpc-listen-port',
    ) as unknown as number;
  }

  /**
   * 重启引擎
   * 先停止当前引擎，然后重新启动
   */
  async restartEngine(): Promise<void> {
    this.engineSupervisor?.reset();
    await this.stopEngine();
    // 等待一段时间确保引擎完全停止
    await this.wait(1000);
    await this.startEngine();
    const ready = await this.initEngineClientWhenReady();
    if (ready) {
      // 引擎重启后恢复监控、Tracker 同步、代理监控与下载通知
      await this.onEngineClientReady();
    } else {
      this.scheduleEngineClientRetry(1);
    }
  }

  /**
   * 强制关闭引擎
   * 直接终止引擎进程，不通过RPC
   */
  forceShutdownEngine(): void {
    this.engine?.stop();
    this.engineSupervisor?.markStopped();
  }

  // ==================== 以下为与渲染进程通信的接口方法 ====================

  /**
   * 从本地存储加载配置
   * 合并系统配置、用户配置和上下文信息，返回完整的应用配置
   * @returns 完整的Aria2应用配置对象
   */
  loadConfigFromNativeStore() {
    const systemConfig = this.configManager?.getSystemConfig() as SystemConfig;
    const userConfig = this.configManager?.getUserConfig() as UserConfig;
    const context = this.context?.get() as ContextType;

    // 合并所有配置信息
    const result = {
      ...systemConfig,
      ...userConfig,
      ...context,
    };
    return result as Aria2AppConfig;
  }

  /**
   * 保存用户偏好设置
   * 接收来自渲染进程的配置更新，分别处理系统配置和用户配置
   * @param config 包含系统配置和用户配置的偏好设置对象
   */
  async savePreference(config: SavePreferenceConfig): Promise<void> {
    const { system, user } = config as SavePreferenceConfig;
    aria2Logger.info('[Yuna-Aria2] save preference keys:', {
      system: Object.keys(system ?? {}),
      user: Object.keys(user ?? {}),
    });

    // 安全相关配置只允许启动时修复
    const blockedKeys = Object.keys(system ?? {}).filter((key) =>
      [
        'rpc-secret',
        'rpc-listen-all',
        'rpc-allow-origin-all',
        'rpc-listen-port',
        'check-certificate',
      ].includes(key),
    );
    if (blockedKeys.length > 0) {
      throw new Error(`安全相关配置不允许运行时修改：${blockedKeys.join(', ')}`);
    }

    // 处理系统配置更新
    if (!isEmpty(system)) {
      aria2Logger.info('[Yuna-Aria2] main save system config keys:', {
        keys: Object.keys(system),
      });
      // 保存到配置管理器
      this.configManager?.setSystemConfig<SystemConfig>(system as SystemConfig);
      // SOCKS5 代理转换为本地 HTTP 桥接后再下发引擎
      const engineOptions = { ...system };
      if (typeof engineOptions['all-proxy'] === 'string') {
        engineOptions['all-proxy'] = await this.resolveProxyUrlForEngine(
          engineOptions['all-proxy'],
        );
      }
      // 通过RPC客户端更新Aria2引擎的全局选项
      try {
        await this.engineClient?.changeGlobalOption(engineOptions);
      } catch (err: unknown) {
        aria2Logger.warn(
          '[Yuna-Aria2] runtime update system config failed:',
          (err as { message?: string }).message,
        );
      }
    }

    // 处理用户配置更新
    if (!isEmpty(user)) {
      aria2Logger.info('[Yuna-Aria2] main save user config keys:', {
        keys: Object.keys(user),
      });
      const proxyPatch = (user as Record<string, unknown>).proxy;
      const userWithoutProxy = { ...user };
      delete (userWithoutProxy as Record<string, unknown>).proxy;
      if (!isEmpty(userWithoutProxy)) {
        this.configManager?.setUserConfig(userWithoutProxy);
      }
      if (proxyPatch) {
        const result = await this.applyProxySettings(
          normalizeProxySettings(proxyPatch),
          true,
        );
        if (!result.ok) {
          throw new Error(`代理应用失败：${result.reason}`);
        }
      }
      this.settingsService?.syncLegacyKeys(
        user as Record<string, unknown>,
      );
      this.syncNotificationPreferences();
    }
  }

  /**
   * 读取限速设置
   * @returns 限速设置
   */
  getSpeedLimitSettings(): SpeedLimitSettings {
    return normalizeSpeedLimitSettings(
      this.configManager?.getUserConfig('speed-limit') ?? {},
    );
  }

  /**
   * 初始化限速控制器
   */
  initSpeedLimitController(): void {
    if (!this.configManager) {
      return;
    }
    this.speedLimitController = new SpeedLimitController({
      getSettings: () => this.getSpeedLimitSettings(),
      saveSettings: (patch) => {
        const next = applySpeedLimitPatch(
          this.getSpeedLimitSettings(),
          patch,
        );
        this.configManager?.setUserConfig('speed-limit', next);
        return next;
      },
      applyLimits: (limits) => this.applySpeedLimitLimits(limits),
      isEngineReady: () => this.engineClientReady && Boolean(this.engineClient),
      emit: (state) => {
        this.speedLimitEvents.emit('change', state);
      },
      isVideoAppRunning: () => false,
    });
    const userConfig = this.configManager.userConfig as unknown as {
      onDidChange: (
        key: string,
        callback: () => void,
      ) => () => EventEmitter;
    };
    this.configListeners['speed-limit'] = userConfig.onDidChange(
      'speed-limit',
      () => {
        void this.speedLimitController?.recompute();
      },
    );
    this.speedLimitController.start();
  }

  /**
   * 应用全局限速
   * @param limits 限速档位
   */
  private async applySpeedLimitLimits(
    limits: { download: number; upload: number },
  ): Promise<void> {
    const download = Math.max(0, Math.floor(limits.download));
    const upload = Math.max(0, Math.floor(limits.upload));
    const options = {
      'max-overall-download-limit': String(download),
      'max-overall-upload-limit': String(upload),
    };
    if (!this.engineClient) {
      throw new Error('Aria2引擎客户端未初始化');
    }
    await this.engineClient.changeGlobalOption(options);
    this.configManager?.setSystemConfig({
      'max-overall-download-limit': download,
      'max-overall-upload-limit': upload,
    });
  }

  /**
   * 读取限速状态
   * @returns 限速状态
   */
  getSpeedLimitState(): SpeedLimitState {
    if (this.speedLimitController) {
      return this.speedLimitController.getState();
    }
    return {
      turtle: 'off',
      effective: { download: 0, upload: 0 },
      activeReason: 'none',
      scheduleActive: false,
      settings: this.getSpeedLimitSettings(),
      updatedAt: Date.now(),
    };
  }

  /**
   * 设置低速模式
   * @param turtle 低速模式
   * @returns 最新状态
   */
  async setSpeedLimitTurtle(turtle: TurtleState): Promise<SpeedLimitState> {
    if (!this.speedLimitController) {
      throw new Error('限速控制器未初始化');
    }
    return this.speedLimitController.setTurtle(turtle);
  }

  /**
   * 设置限速档位
   * @param patch 限速补丁
   * @returns 最新状态
   */
  async setSpeedLimitProfile(
    patch: SpeedLimitSettingsPatch,
  ): Promise<SpeedLimitState> {
    if (!this.speedLimitController) {
      throw new Error('限速控制器未初始化');
    }
    return this.speedLimitController.setProfile(patch);
  }

  /**
   * 从历史峰值估算链路容量
   * @param request 请求
   * @returns 估算结果
   */
  async estimateSpeedLimitFromPeak(request: {
    download?: number;
    upload?: number;
    headroomPercent?: number;
  }): Promise<{
    ok: boolean;
    reason: string;
    peak: SpeedLimitHistoryPeak;
    state: SpeedLimitState;
  }> {
    if (!this.speedLimitController) {
      throw new Error('限速控制器未初始化');
    }
    const settings = this.getSpeedLimitSettings();
    const hasInput =
      Number.isFinite(request.download) || Number.isFinite(request.upload);
    const peak = hasInput
      ? {
          download: Math.max(0, Number(request.download) || 0),
          upload: Math.max(0, Number(request.upload) || 0),
          sampleCount: 1,
        }
      : computePeakFromSamples(
          getAria2HistoryStore().querySamples(Date.now() - 7 * 86_400_000, 5000),
        );
    if (peak.sampleCount === 0 || (peak.download === 0 && peak.upload === 0)) {
      return {
        ok: false,
        reason: '没有可用的历史速度采样',
        peak,
        state: this.speedLimitController.getState(),
      };
    }
    const state = await this.speedLimitController.setProfile(
      buildPeakEstimatePatch(
        peak,
        request.headroomPercent ??
          settings.auto.adaptive.headroomPercent,
      ),
    );
    return { ok: true, reason: '', peak, state };
  }

  /**
   * 运行测速
   * @returns 测速结果
   */
  async runSpeedLimitTest(): Promise<SpeedTestResult> {
    const settings = this.getSpeedLimitSettings();
    const result = await runSpeedTest(settings.auto.adaptive.speedTest);
    if (result.ok && this.speedLimitController) {
      await this.speedLimitController.setProfile(
        buildPeakEstimatePatch(
          {
            download: result.download,
            upload: result.upload,
            sampleCount: 1,
          },
          settings.auto.adaptive.headroomPercent,
        ),
      );
    }
    return result;
  }

  /**
   * 停止限速控制器
   */
  stopSpeedLimit(): void {
    this.speedLimitController?.stop();
    this.speedLimitController = undefined;
  }

  /**
   * 启动Tracker自动同步
   * 根据用户配置的开关与间隔，定期抓取并更新bt-tracker
   */
  startTrackerAutoSync() {
    if (!this.configManager) {
      return;
    }
    const enabled = this.configManager.getUserConfig(
      'auto-sync-tracker',
      true,
    ) as boolean;
    if (!enabled) {
      return;
    }
    // 避免重复启动
    if (this.trackerSyncTimer) {
      clearInterval(this.trackerSyncTimer);
    }
    this.trackerSyncTimer = setInterval(() => {
      this.syncTrackersAndUpdateConfig().catch((err: unknown) => {
        aria2Logger.warn(
          '[Yuna-Aria2] auto sync trackers failed:',
          (err as { message?: string }).message,
        );
      });
    }, this.getTrackerIntervalMs());
  }

  /**
   * 获取 Tracker 自动同步间隔
   * @returns 间隔毫秒数
   */
  getTrackerIntervalMs() {
    const hours = Number(
      this.configManager?.getUserConfig('tracker-sync-interval-hours', 12) ??
        12,
    );
    const safeHours =
      Number.isFinite(hours) && hours >= 1 && hours <= 168 ? hours : 12;
    return safeHours * 60 * 60 * 1000;
  }

  /**
   * 监听Tracker自动同步开关
   * 用户切换后立即启动或停止定时同步
   */
  watchTrackerAutoSyncChange() {
    if (!this.configManager) {
      return;
    }
    const key = 'auto-sync-tracker';
    this.configListeners[key] = (this.configManager.userConfig as any).onDidChange(
      key,
      (newValue: boolean | undefined) => {
        aria2Logger.info(
          '[Yuna-Aria2] detected auto-sync-tracker change:',
          newValue,
        );
        if (newValue) {
          this.startTrackerAutoSync();
        } else {
          this.stopTrackerAutoSync();
        }
      },
    );

    // 同步间隔变化时重建定时器
    const intervalKey = 'tracker-sync-interval-hours';
    this.configListeners[intervalKey] = (
      this.configManager.userConfig as any
    ).onDidChange(intervalKey, () => {
      const enabled = Boolean(
        this.configManager?.getUserConfig('auto-sync-tracker', true),
      );
      if (enabled) {
        this.startTrackerAutoSync();
      }
    });
  }

  /**
   * 停止Tracker自动同步
   */
  stopTrackerAutoSync() {    if (this.trackerSyncTimer) {
      clearInterval(this.trackerSyncTimer);
      this.trackerSyncTimer = undefined;
    }
  }

  /**
   * 抓取Tracker并更新系统配置与引擎全局选项
   * 在引擎启动前调用确保参数生效；运行时调用则通过RPC更新全局选项
   */
  async syncTrackersAndUpdateConfig(force = false): Promise<void> {
    if (this.trackerSyncInFlight) {
      if (!force) {
        return this.trackerSyncInFlight;
      }
      // 新源保存需要等待旧任务结束后重新抓取，避免旧结果覆盖新配置
      await this.trackerSyncInFlight;
    }

    this.trackerSyncInFlight = this.performTrackerSync().finally(() => {
      this.trackerSyncInFlight = undefined;
    });

    return this.trackerSyncInFlight;
  }

  /**
   * 执行Tracker抓取与配置更新
   */
  private async performTrackerSync(): Promise<void> {
    if (!this.trackerService) {
      return;
    }
    try {
      await this.trackerService.sync('scheduled');
    } catch (err) {
      aria2Logger.warn(
        '[Yuna-Aria2] tracker sync failed:',
        (err as ErrorType).message,
      );
    }
  }

  /**
   * 获取Tracker同步状态
   * @returns 同步状态
   */
  getTrackerSyncState(): Aria2TrackerSyncState {
    if (this.trackerService) {
      return this.trackerService.getLegacySyncState();
    }
    const autoSync = Boolean(
      this.configManager?.getUserConfig('auto-sync-tracker', true),
    );
    return {
      ...this.trackerSyncState,
      autoSync,
      intervalMs: this.getTrackerIntervalMs(),
    };
  }

  /**
   * 保存Tracker源并立即同步
   * @param sources 源地址列表
   * @returns 同步状态
   */
  async saveTrackerSources(sources: string[]): Promise<Aria2TrackerSyncState> {
    if (!this.trackerService) {
      throw new Error('Tracker 服务未初始化');
    }
    const normalized = [...new Set(
      sources.map((item) => item.trim()).filter((item) => item.length > 0),
    )];
    if (normalized.length === 0) {
      throw new Error('Tracker源不能为空');
    }
    await this.trackerService.saveSources(normalized, 'tracker');
    return this.getTrackerSyncState();
  }

  /**
   * 立即同步Tracker
   * @returns 同步状态
   */
  async syncTrackersNow(): Promise<Aria2TrackerSyncState> {
    await this.trackerService?.sync('manual');
    return this.getTrackerSyncState();
  }

  /**
   * 获取NAT端口映射状态
   * @returns NAT状态
   */
  getNatStatus(): Aria2NatStatus {
    const enabled = Boolean(
      this.settingsService?.getNat().enabled ??
        this.configManager?.getUserConfig('enable-upnp', true),
    );
    const btPort = Number(this.configManager?.getSystemConfig('listen-port') ?? 0);
    const dhtPort = Number(
      this.configManager?.getSystemConfig('dht-listen-port') ?? 0,
    );
    const upnpStatus = this.upnp?.getStatus() ?? {
      clientActive: false,
      mappings: {},
      lastError: '',
      lastAttemptAt: 0,
      preferredProtocol: 'auto',
      mappingTtl: 1200,
      gateway: '',
    };

    return {
      enabled,
      engineRunning: this.isRunning(),
      clientActive: upnpStatus.clientActive,
      btPort,
      dhtPort,
      mappings: Object.entries(upnpStatus.mappings).map(([port, mapped]) => ({
        port: Number(port),
        mapped,
      })),
      lastError: upnpStatus.lastError,
      lastAttemptAt: upnpStatus.lastAttemptAt,
      preferredProtocol: upnpStatus.preferredProtocol,
      mappingTtl: upnpStatus.mappingTtl,
      gateway: upnpStatus.gateway,
    };
  }

  /**
   * 刷新NAT端口映射
   * @returns 最新NAT状态
   */
  async refreshNatMapping(): Promise<Aria2NatStatus> {
    await this.stopUPnPMapping();
    await this.startUPnPMapping();
    const status = this.getNatStatus();
    Aria2Monitor.reportNatChanged(status);
    return status;
  }

  // ==================== 代理作用域与桥接管理 ====================

  /**
   * 初始化代理控制器
   */
  initProxyController(): void {
    this.proxyDetector = new SystemProxyDetector();
    this.proxyBridge = new ProxyBridgeManager();
    this.proxyApplier = new ProxyApplier({
      applyDownloadProxy: (options) => this.applyDownloadProxy(options),
      invalidateTrackerProxy: () => undefined,
      bridge: this.proxyBridge,
      applyUpdateAppProxy: (config) => this.applyElectronProxy(config),
    });
    this.appliedProxyPolicy = new AppliedProxyPolicy();
  }

  /**
   * 读取代理设置
   * @returns 代理设置
   */
  getProxySettings(): ProxySettings {
    const raw = this.configManager?.getUserConfig('proxy');
    return needsProxyMigration(raw)
      ? migrateLegacyProxySettings(
          raw && typeof raw === 'object'
            ? (raw as Record<string, unknown>)
            : {},
        )
      : normalizeProxySettings(raw);
  }

  /**
   * 引擎启动前应用代理
   */
  async applyProxyBeforeEngine(): Promise<void> {
    if (!this.configManager) {
      return;
    }
    const settings = this.getProxySettings();
    if (settings.enabled) {
      await this.applyProxySettings(settings, false);
      return;
    }
    const autoDetect = Boolean(
      this.configManager.getUserConfig('auto-detect-proxy', true),
    );
    if (autoDetect) {
      await this.autoDetectAndApplyProxy();
      return;
    }
    await this.applyProxySettings(
      normalizeProxySettings({ ...settings, enabled: false }),
      false,
    );
  }

  /**
   * 引擎就绪后重新应用代理
   */
  async applyProxyOnEngineReady(): Promise<void> {
    if (!this.proxyApplier) {
      return;
    }
    const settings = this.activeProxySettings ?? this.getProxySettings();
    try {
      const report = await this.proxyApplier.applyAll(settings);
      const snapshot = this.buildProxySnapshot(report);
      if (!snapshot) {
        this.appliedProxyPolicy.markUnavailable();
        return;
      }
      this.activeProxySettings = settings;
      this.resolvedFetchProxyUrl = report.updateTrackersProxy ?? '';
      this.appliedProxyPolicy.commit(snapshot);
    } catch (error) {
      this.appliedProxyPolicy.markUnavailable();
      aria2Logger.warn(
        '[Yuna-Aria2] apply proxy on engine ready failed:',
        (error as { message?: string }).message,
      );
    }
  }

  /**
   * 监听代理相关配置变更
   */
  watchProxyConfigChange(): void {
    if (!this.configManager) {
      return;
    }
    const { userConfig } = this.configManager;
    const config = userConfig as unknown as {
      onDidChange: (
        key: string,
        callback: (value: unknown) => void,
      ) => () => EventEmitter;
    };
    this.configListeners['proxy'] = config.onDidChange('proxy', (value) => {
      if (this.applyingProxySettings) {
        return;
      }
      const next = normalizeProxySettings(value);
      if (
        this.activeProxySettings &&
        JSON.stringify(next) === JSON.stringify(this.activeProxySettings)
      ) {
        return;
      }
      void this.applyProxySettings(next, false);
    });
    this.configListeners['auto-detect-proxy'] = config.onDidChange(
      'auto-detect-proxy',
      (value) => {
        if (value) {
          void this.autoDetectAndApplyProxy().then(() =>
            this.startProxyMonitor(),
          );
          return;
        }
        this.stopProxyMonitor();
        if (!this.getProxySettings().enabled) {
          void this.applyProxySettings(
            normalizeProxySettings({
              ...this.getProxySettings(),
              enabled: false,
            }),
            false,
          );
        }
      },
    );
  }

  /**
   * 将代理地址转换为旧版引擎可用地址
   * @param proxyUrl 代理地址
   * @returns 引擎可用的代理地址
   */
  async resolveProxyUrlForEngine(proxyUrl: string): Promise<string> {
    const value = proxyUrl.trim();
    if (!value) {
      await this.stopSocksBridge();
      return '';
    }
    if (!isSocks5ProxyUrl(value)) {
      await this.stopSocksBridge();
      return value;
    }
    if (!this.socksBridge) {
      this.socksBridge = new Socks5Bridge();
    }
    return this.socksBridge.start(value);
  }

  /**
   * 停止旧版 SOCKS5 桥接
   */
  async stopSocksBridge(): Promise<void> {
    const bridge = this.socksBridge;
    this.socksBridge = undefined;
    await bridge?.stop();
  }

  /**
   * 应用代理设置
   * @param input 代理设置
   * @param persist 是否持久化
   * @returns 应用结果
   */
  async applyProxySettings(
    input: ProxySettings,
    persist = true,
  ): Promise<{
    ok: boolean;
    reason: string;
    snapshot: AppliedProxySnapshot | null;
  }> {
    if (!this.proxyApplier) {
      return { ok: false, reason: '代理应用器未初始化', snapshot: null };
    }
    if (this.applyingProxySettings) {
      return {
        ok: false,
        reason: '代理设置正在应用，请稍后重试',
        snapshot: this.appliedProxyPolicy.snapshot(),
      };
    }
    this.applyingProxySettings = true;
    const previous = this.activeProxySettings ?? this.getProxySettings();
    const validation = validateProxySettings(input);
    if (!validation.ok) {
      this.applyingProxySettings = false;
      this.appliedProxyPolicy.markUnavailable();
      this.proxyFailure = {
        reason: validation.reason,
        hint: '修正代理地址、端口、认证或绕过列表后重新保存。',
        recoverable: true,
        at: Date.now(),
      };
      return {
        ok: false,
        reason: validation.reason,
        snapshot: null,
      };
    }
    const next = normalizeProxySettings(input);
    try {
      const report = await this.proxyApplier.applyAll(next);
      const snapshot = this.buildProxySnapshot(report);
      if (!snapshot) {
        this.appliedProxyPolicy.markUnavailable();
        await this.rollbackProxySettings(previous);
        if (persist) {
          this.configManager?.setUserConfig('proxy', previous);
        }
        this.proxyFailure = {
          reason: '下载代理不可用',
          hint: '检查代理是否在线，或关闭代理改用直连后重试任务。',
          recoverable: true,
          at: Date.now(),
        };
        return {
          ok: false,
          reason: '下载代理不可用，已关闭代理路由',
          snapshot: null,
        };
      }
      if (persist) {
        this.configManager?.setUserConfig('proxy', next);
      }
      this.activeProxySettings = next;
      this.resolvedFetchProxyUrl = report.updateTrackersProxy ?? '';
      this.appliedProxyPolicy.commit(snapshot);
      this.proxyFailure = null;
      return {
        ok: true,
        reason: '',
        snapshot: this.appliedProxyPolicy.snapshot(),
      };
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : String(error);
      const failure = classifyProxyFailure(reason);
      this.proxyFailure = {
        reason: maskProxyCredentialsInText(reason).slice(0, 300),
        hint: failure.hint,
        recoverable: failure.recoverable,
        at: Date.now(),
      };
      await this.rollbackProxySettings(previous);
      if (persist) {
        this.configManager?.setUserConfig('proxy', previous);
      }
      return {
        ok: false,
        reason: formatProxyFailureReason(reason),
        snapshot: this.appliedProxyPolicy.snapshot(),
      };
    } finally {
      this.applyingProxySettings = false;
    }
  }

  /**
   * 回退代理设置
   * @param previous 旧设置
   */
  private async rollbackProxySettings(previous: ProxySettings): Promise<void> {
    if (!this.proxyApplier || !validateProxySettings(previous).ok) {
      this.appliedProxyPolicy.markUnavailable();
      return;
    }
    try {
      const report = await this.proxyApplier.applyAll(previous);
      const snapshot = this.buildProxySnapshot(report);
      if (!snapshot) {
        this.appliedProxyPolicy.markUnavailable();
        return;
      }
      this.activeProxySettings = previous;
      this.resolvedFetchProxyUrl = report.updateTrackersProxy ?? '';
      this.appliedProxyPolicy.commit(snapshot);
      aria2Logger.warn('[Yuna-Aria2] proxy rolled back to previous settings');
    } catch (error) {
      this.appliedProxyPolicy.markUnavailable();
      aria2Logger.warn(
        '[Yuna-Aria2] proxy rollback failed:',
        (error as { message?: string }).message,
      );
    }
  }

  /**
   * 构建代理快照
   * @param report 应用报告
   * @returns 快照
   */
  private buildProxySnapshot(
    report: ProxyApplyReport,
  ): AppliedProxySnapshot | null {
    if (report.result.downloadProxy === 'unavailable') {
      return null;
    }
    const applied =
      report.result.downloadProxy === 'applied'
        ? report.result.appliedProxy
        : null;
    return {
      downloadProxy: applied?.allProxy ?? '',
      downloadNoProxy: applied?.noProxy ?? '',
      updateAppProxy: report.updateAppProxy,
      updateTrackersProxy: report.updateTrackersProxy,
      appliedAt: Date.now(),
      generation: 0,
    };
  }

  /**
   * 应用下载代理
   * @param options 代理选项
   * @returns 是否成功
   */
  private async applyDownloadProxy(
    options: { allProxy: string; noProxy: string } | null,
  ): Promise<boolean> {
    const allProxy = options?.allProxy ?? '';
    const noProxy = options?.noProxy ?? '';
    const credentials = splitProxyCredentials(allProxy);
    const proxyUser = credentials.user;
    const proxyPassword = credentials.password;
    const proxyUrl = credentials.url;
    this.configManager?.setSystemConfig('all-proxy', proxyUrl);
    this.configManager?.setSystemConfig('no-proxy', noProxy);
    this.configManager?.setSystemConfig('all-proxy-user', proxyUser);
    this.configManager?.setSystemConfig('all-proxy-passwd', proxyPassword);
    if (!this.engineClient) {
      return true;
    }
    try {
      await this.engineClient.changeGlobalOption({
        'all-proxy': proxyUrl,
        'no-proxy': noProxy,
        'all-proxy-user': proxyUser,
        'all-proxy-passwd': proxyPassword,
      });
      return true;
    } catch (error) {
      aria2Logger.warn(
        '[Yuna-Aria2] apply download proxy failed:',
        (error as { message?: string }).message,
      );
      return false;
    }
  }

  /**
   * 应用 Electron 会话代理
   * @param config 代理配置
   */
  private async applyElectronProxy(
    config: ElectronProxyConfig | null,
  ): Promise<void> {
    await session.defaultSession.setProxy(
      config
        ? {
            mode: 'fixed_servers',
            proxyRules: config.proxyRules,
            proxyBypassRules: config.proxyBypassRules,
          }
        : { mode: 'direct' },
    );
  }

  /**
   * 导入系统代理并应用
   * @returns 导入结果
   */
  async importSystemProxyFromOS(): Promise<{
    ok: boolean;
    reason: string;
    settings: ProxySettings;
    snapshot: AppliedProxySnapshot | null;
    source: SystemProxySource;
    fallback: boolean;
  }> {
    if (!this.proxyDetector) {
      this.proxyDetector = new SystemProxyDetector();
    }
    const resolution = await resolveSystemProxy(this.proxyDetector);
    const current = this.getProxySettings();
    if (!resolution.result) {
      this.proxyFailure = {
        reason: resolution.reason,
        hint: '改用固定 HTTP/HTTPS 代理或关闭代理使用直连，然后重新保存。',
        recoverable: true,
        at: Date.now(),
      };
      return {
        ok: false,
        reason: resolution.reason,
        settings: current,
        snapshot: this.appliedProxyPolicy.snapshot(),
        source: resolution.source,
        fallback: true,
      };
    }
    const next = this.buildProxySettingsFromSystem(resolution.result, current);
    const outcome = await this.applyProxySettings(next, true);
    return {
      ...outcome,
      settings: next,
      source: resolution.source,
      fallback: false,
    };
  }

  /**
   * 校验代理
   * @param input 代理设置
   * @returns 校验结果
   */
  async validateProxy(
    input?: ProxySettings,
  ): Promise<ProxyValidationResult> {
    return validateProxyEndpoint(input ?? this.getProxySettings());
  }

  /**
   * 读取已应用代理
   * @returns 已应用代理信息
   */
  getAppliedProxy(): {
    settings: ProxySettings;
    active: ProxySettings | null;
    snapshot: AppliedProxySnapshot | null;
    capabilities: ProxyCapabilities;
    bridge: ReturnType<ProxyBridgeManager['getStatus']> | null;
    failure: ProxyFailureReport | null;
  } {
    return {
      settings: this.getProxySettings(),
      active: this.activeProxySettings ?? null,
      snapshot: this.appliedProxyPolicy.snapshot(),
      capabilities: {
        download: true,
        updateApp: true,
        updateTrackers: true,
        plugins: false,
        pluginsReason: '当前宿主未提供插件网络代理接入点',
        pac: false,
        pacReason:
          'aria2 无法直接读取 PAC；导入时仅使用系统或 Electron 解析出的固定代理。',
        socks5: true,
        socks5Reason:
          '桌面端通过本地 HTTP 桥接支持 SOCKS5；Headless 仅支持 HTTP/HTTPS 代理。',
      },
      bridge: this.proxyBridge?.getStatus() ?? null,
      failure: this.proxyFailure,
    };
  }

  /**
   * 由系统代理构建设置
   * @param detected 系统代理
   * @param current 当前设置
   * @returns 代理设置
   */
  private buildProxySettingsFromSystem(
    detected: SystemProxyResult,
    current: ProxySettings,
  ): ProxySettings {
    const hasScopes =
      current.scopes.download ||
      current.scopes.updateApp ||
      current.scopes.updateTrackers ||
      current.scopes.plugins;
    return normalizeProxySettings({
      ...current,
      enabled: true,
      protocol: detected.protocol,
      host: detected.host,
      port: detected.port,
      user: detected.user ?? '',
      password: detected.password ?? '',
      bypass: detected.bypass ?? current.bypass,
      scopes: hasScopes
        ? current.scopes
        : {
            ...current.scopes,
            download: true,
            updateTrackers: true,
          },
    });
  }

  /**
   * 自动检测系统代理并应用
   */
  async autoDetectAndApplyProxy(): Promise<void> {
    if (!this.configManager) {
      return;
    }
    if (this.getProxySettings().enabled) {
      aria2Logger.info(
        '[Yuna-Aria2] user proxy is enabled, skip auto-detect',
      );
      return;
    }
    const autoDetect = Boolean(
      this.configManager.getUserConfig('auto-detect-proxy', true),
    );
    if (!autoDetect) {
      return;
    }
    if (!this.proxyDetector) {
      this.proxyDetector = new SystemProxyDetector();
    }
    const resolution = await resolveSystemProxy(this.proxyDetector);
    if (!resolution.result) {
      await this.applyProxySettings(
        normalizeProxySettings({
          ...this.getProxySettings(),
          enabled: false,
        }),
        false,
      );
      return;
    }
    const next = this.buildProxySettingsFromSystem(
      resolution.result,
      this.getProxySettings(),
    );
    await this.applyProxySettings(next, false);
  }

  /**
   * 启动系统代理动态监控
   */
  startProxyMonitor(): void {
    if (!this.configManager) {
      return;
    }
    if (this.getProxySettings().enabled) {
      return;
    }
    const autoDetect = Boolean(
      this.configManager.getUserConfig('auto-detect-proxy', true),
    );
    if (!autoDetect) {
      return;
    }
    if (!this.proxyDetector) {
      this.proxyDetector = new SystemProxyDetector();
    }
    if (this.proxyMonitorTimer) {
      clearInterval(this.proxyMonitorTimer);
    }
    this.proxyMonitorTimer = setInterval(() => {
      this.checkAndUpdateProxy().catch((err: unknown) => {
        aria2Logger.warn(
          '[Yuna-Aria2] proxy monitor check failed:',
          (err as { message?: string }).message,
        );
      });
    }, this.proxyDetector.getCheckInterval());
    aria2Logger.info('[Yuna-Aria2] system proxy monitor started');
  }

  /**
   * 停止系统代理动态监控
   */
  stopProxyMonitor(): void {
    if (this.proxyMonitorTimer) {
      clearInterval(this.proxyMonitorTimer);
      this.proxyMonitorTimer = undefined;
      aria2Logger.info('[Yuna-Aria2] system proxy monitor stopped');
    }
  }

  /** 启动全局下载通知监听 */
  startDownloadNoticeService(): void {
    if (!this.engineClient) {
      return;
    }
    initDownloadNoticeService({
      getEngineClient: () => this.engineClient,
    });
  }

  /** 停止全局下载通知监听（引擎由外部直接关闭时调用） */
  stopDownloadNotice(): void {
    stopDownloadNoticeService();
  }

  /**
   * 执行一次代理检测并更新Aria2配置
   * 检测到代理变化时，更新系统配置并通过RPC动态更新引擎全局选项
   * 支持代理的开启、关闭和切换场景
   */
  private async checkAndUpdateProxy(): Promise<void> {
    if (!this.proxyDetector || !this.configManager) {
      return;
    }
    if (this.getProxySettings().enabled) {
      this.stopProxyMonitor();
      return;
    }
    const resolution = await resolveSystemProxy(this.proxyDetector);
    const detected = resolution.result;
    const current = this.getProxySettings();
    const next = detected
      ? this.buildProxySettingsFromSystem(detected, current)
      : normalizeProxySettings({ ...current, enabled: false });
    if (
      this.activeProxySettings &&
      JSON.stringify(next) === JSON.stringify(this.activeProxySettings)
    ) {
      return;
    }
    aria2Logger.info(
      '[Yuna-Aria2] system proxy changed:',
      detected ? `${detected.host}:${detected.port}` : 'direct',
    );
    await this.applyProxySettings(next, false);
  }
}

// 导出Aria2应用程序单例实例
export const Aria2Application = new Aria2ApplicationClass();

// 注册媒体分片引擎工厂（媒体下载复用 aria2 分片能力）
registerMediaSegmentEngineFactory(() => {
  const client = Aria2Application.engineClient;
  return client
    ? new HybridSegmentEngine(
        new Aria2SegmentEngine(client),
        new HttpRangeSegmentEngine(),
      )
    : null;
});
