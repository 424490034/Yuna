import { rmSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { createApp } from './app';
import { createDeviceTokenStore } from './auth/deviceTokenStore';
import { provisionOperatorToken } from './auth/operatorToken';
import { createPairingService } from './auth/pairing';
import { loadTlsConfig } from './auth/tls';
import {
  DEFAULT_CLEANUP_ENABLED,
  DEFAULT_CLEANUP_INTERVAL_MS,
  DEFAULT_CLEANUP_RETENTION_DAYS,
  loadServerConfig,
} from './config';
import type { TaskDto } from './core/types';
import { applyFinalizeRenameToTask } from './core/finalizeRename';
import { Aria2DownloadCore } from './core/downloadCore';
import { Aria2RpcClient } from './core/aria2RpcClient';
import { createPersistentTorrentStore } from './core/btStorage/torrentStore';
import { createStorageJournal } from './core/btStorage/journal';
import { createAria2StorageEngine } from './core/btStorage/engine';
import { createStorageService } from './core/btStorage/service';
import { createTaskVerificationStore } from './core/btStorage/verificationStore';
import { ensureDirectoryExists } from './core/directoryPolicy';
import { createDefaultSettings, type ServerSettings } from './core/settings';
import {
  createTrackerService,
  TrackerSyncScheduler,
} from './core/tracker';
import { GeoIpService } from './core/geoip';
import {
  assertSafeMediaUrl,
  createHttpSegmentEngine,
  createJsonMediaTaskStore,
  createMediaService,
  MEDIA_TEMP_PREFIX,
  persistMediaTerminal,
} from './core/media';
import { closeServer } from './http/closeServer';
import { createHeadlessPluginManager } from './core/plugins';
import {
  HeadlessNatMapping,
  NatService,
  type NatEnginePorts,
} from './core/nat';
import {
  SpeedLimitService,
  applySpeedLimitPatch,
} from './core/speedLimit';
import { mergeTuningBaseline } from './core/tuning';
import { createSeedTargetEnforcer } from './core/seedTargetEnforcer';
import { NatDiagnosticsStore } from '../main/utils/aria2/natDiagnostics/persistence';
import {
  createFinalizeJournal,
  recoverFinalizeJournal,
} from '../main/utils/downloadPlugins/finalizeJournal';
import { collectActiveControlProtection } from './cleanup/aria2Control';
import { createResidualCleanupService } from './cleanup/service';
import { createHistoryStore } from './history/historyStore';
import { createTerminalJournal } from './history/terminalJournal';
import { replayTerminalJournal } from './history/terminalRecovery';
import { createShutdownOrchestrator } from './lifecycle';
import {
  configureFileLogging,
  logError,
  logInfo,
  logWarn,
} from './logger';
import { createSettingsStore } from './settings/settingsStore';
import { forceKillActiveProcesses } from './utils/processGuard';
import { loadNoticePolicy } from './notice/policy';
import { createBridgeRuntime } from './bridgeSecure';
import { closeMdxpEventStreams } from './mdxp/sse';
import {
  createNasRuntime,
  prepareNasSocket,
  secureNasSocket,
  type NasPlatformRuntime,
} from './platform';

/**
 * 启动 Headless Server
 */
const main = async (): Promise<void> => {
  const config = loadServerConfig();
  configureFileLogging(
    config.logFile
      ? {
          file: config.logFile,
          maxBytes: config.logMaxBytes,
          maxFiles: config.logMaxFiles,
        }
      : null,
  );
  await ensureDirectoryExists(config.downloadDir);
  const nasRuntime: NasPlatformRuntime | null =
    config.nas.mode === 'operator' ? null : createNasRuntime(config.nas);

  let operatorToken = '';
  let operatorSource = '';
  let operatorFilePath = '';
  if (!nasRuntime) {
    const operator = provisionOperatorToken({
      dataDir: config.dataDir,
      bindLoopback: config.bindLoopback,
      env: {
        ...process.env,
        YUNA_OPERATOR_TOKEN_FILE: config.operatorTokenFile,
      },
    });
    operatorToken = operator.token;
    operatorSource = operator.source;
    operatorFilePath = operator.filePath;
  }
  config.authToken = operatorToken;
  const deviceTokens = createDeviceTokenStore(config.deviceTokensFile);
  deviceTokens.load();
  const pairing = createPairingService({ store: deviceTokens });
  const tls = loadTlsConfig({
    certFile: config.tlsCertFile,
    keyFile: config.tlsKeyFile,
  });

  const rpc = new Aria2RpcClient({
    url: config.aria2RpcUrl,
    secret: config.aria2Secret,
    timeoutMs: config.aria2TimeoutMs,
  });
  const settingsStore = createSettingsStore(config.settingsFile);
  const historyStore = createHistoryStore(config.historyFile, config.maxHistory);
  const terminalJournal = createTerminalJournal(config.terminalJournalFile);
  const torrentStore = createPersistentTorrentStore({
    dataDir: config.dataDir,
    maxBytes: config.maxTorrentUploadBytes,
  });
  let currentSettings: ServerSettings = createDefaultSettings();

  /**
   * 将持久化通知偏好同步到历史存储
   * 保留环境变量提供的保留条数与保留天数
   * @param settings 当前服务设置
   */
  const applyNoticePolicy = (settings: ServerSettings): void => {
    historyStore.setNoticePolicy({
      ...loadNoticePolicy(),
      ...settings.notifications,
    });
  };
  applyNoticePolicy(currentSettings);

  /**
   * 生成按聚合时长分桶的通知幂等键
   * @param prefix 分类前缀
   * @param detail 通知详情
   * @param now 当前时间
   * @returns 幂等键
   */
  const buildAggregatedNoticeKey = (
    prefix: string,
    detail: string,
    now: number,
  ): string => {
    const windowSec = Math.max(
      1,
      currentSettings.notifications.durationSec,
    );
    const bucket = Math.floor(now / (windowSec * 1000));
    return `${prefix}:${detail}:${bucket}`;
  };

  let enginePorts: NatEnginePorts = {
    btPort: 6881,
    dhtPort: 6881,
    engineRunning: false,
  };
  let engineReady = false;
  const terminalState: {
    handler?: (task: TaskDto) => Promise<TaskDto | null>;
  } = {};
  let trackerScheduler: TrackerSyncScheduler | null = null;
  let speedLimitEffective: (() => { download: number; upload: number }) | null =
    null;
  const core = new Aria2DownloadCore({
    rpc,
    policy: {
      defaultDir: config.downloadDir,
      allowedDirs: config.allowedDirs,
    },
    allowedSchemes: config.allowedSchemes,
    maxTasksPerAdd: config.maxTasksPerAdd,
    fileDeletion: {
      mode: config.deleteMode,
      trashDir: config.trashDir,
    },
    settingsStore,
    historyStore,
    terminalJournal,
    torrentCache: torrentStore,
    maxHistory: config.maxHistory,
    onSettingsChange: (settings) => {
      currentSettings = settings;
      applyNoticePolicy(settings);
      trackerScheduler?.applySettings(settings);
    },
    getSpeedLimitEffective: () =>
      speedLimitEffective?.() ?? { download: 0, upload: 0 },
    onTerminalTask: async (task) => {
      if (!terminalState.handler) {
        return null;
      }
      return terminalState.handler(task);
    },
  });
  const seedTargetEnforcer = createSeedTargetEnforcer({
    rpc,
    getDefaultTarget: () => currentSettings.tuning,
  });

  if (await settingsStore.exists()) {
    try {
      const saved = await settingsStore.read();
      applyNoticePolicy(saved);
      await core.updateSettings(saved);
      logInfo(`settings applied: ${config.settingsFile}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logError(`应用已保存设置失败：${message}`);
    }
  }

  try {
    const replayed = await replayTerminalJournal({
      journal: terminalJournal,
      historyStore,
      maxHistory: config.maxHistory,
    });
    if (replayed.recovered > 0) {
      logInfo(`终态 journal 已恢复 ${replayed.recovered} 条记录`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logWarn(`终态 journal 回放失败：${message}`);
  }

  const trackerService = createTrackerService({
    getSettings: () => core.getSettings(),
    updateSettings: (input, updateOptions) =>
      core.updateSettings(input, updateOptions),
    stateFile: path.join(config.dataDir, 'tracker-state.json'),
  });
  trackerScheduler = new TrackerSyncScheduler({
    service: trackerService,
    getSettings: () => core.getSettings(),
    onError: (error) => {
      const message = error instanceof Error ? error.message : String(error);
      logWarn(`Tracker 定时同步失败：${message}`);
      const now = Date.now();
      void historyStore.emitNotification({
        sourceKey: buildAggregatedNoticeKey('tracker', 'sync-failed', now),
        category: 'tracker',
        severity: 'warning',
        title: 'Tracker 同步失败',
        body: message,
        gid: '',
        createTime: now,
      });
    },
  });
  trackerScheduler.applySettings(currentSettings);

  const refreshEngineState = async (): Promise<void> => {
    try {
      const options = await rpc.getGlobalOption();
      const btPort = Number(options['listen-port']);
      const dhtPort = Number(options['dht-listen-port']);
      enginePorts = {
        btPort: Number.isInteger(btPort) && btPort > 0 ? btPort : 6881,
        dhtPort: Number.isInteger(dhtPort) && dhtPort > 0 ? dhtPort : 6881,
        engineRunning: true,
      };
      engineReady = true;
      void trackerScheduler?.start();
    } catch {
      enginePorts = { ...enginePorts, engineRunning: false };
      engineReady = false;
    }
  };
  /**
   * 扫描做种任务并记录目标预警
   */
  const enforceSeedTargets = async (): Promise<void> => {
    try {
      await seedTargetEnforcer.sweep();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logWarn(`做种目标扫描失败：${message}`);
    }
  };
  void refreshEngineState();
  const engineTimer = setInterval(() => {
    void refreshEngineState();
    void enforceSeedTargets();
  }, 15000);
  engineTimer.unref();

  const natStore = new NatDiagnosticsStore(config.natDiagnosticsFile);
  const natMapping = new HeadlessNatMapping(() => currentSettings.nat);
  natMapping.applySettings(currentSettings.nat);
  const natService = new NatService({
    getSettings: () => currentSettings.nat,
    getEngine: () => enginePorts,
    getMappingStatus: () => natMapping.getStatus(),
    remap: async () => {
      natMapping.applySettings(currentSettings.nat);
      await natMapping.mapPorts([enginePorts.btPort, enginePorts.dhtPort]);
    },
    persist: (state) => natStore.save(state),
    initialState: natStore.load(),
  });
  natMapping.start();
  void natMapping
    .mapPorts([enginePorts.btPort, enginePorts.dhtPort])
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      logWarn(`NAT 端口映射初始化失败：${message}`);
    });

  const geoipService = new GeoIpService({
    dbPath: config.geoipDbFile,
    getSettings: () => currentSettings.geoip,
    updateSettings: (patch) => {
      const next = { ...currentSettings.geoip, ...patch };
      currentSettings = { ...currentSettings, geoip: next };
      void core.updateSettings({ geoip: next }).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        logError(`保存 GeoIP 设置失败：${message}`);
      });
    },
  });
  void geoipService.start().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    logWarn(`GeoIP 初始化失败：${message}`);
  });

  const speedLimitService = new SpeedLimitService({
    getSettings: () => currentSettings.speedLimit,
    saveSettings: (patch) => {
      // 深合并补丁，避免局部更新覆盖日程/自适应等兄弟字段
      const next = applySpeedLimitPatch(currentSettings.speedLimit, patch);
      currentSettings = { ...currentSettings, speedLimit: next };
      void core.updateSettings({ speedLimit: next }).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        logError(`保存限速设置失败：${message}`);
      });
      return next;
    },
    rpc: {
      changeGlobalOption: (options) =>
        rpc.changeGlobalOption(
          mergeTuningBaseline(options, currentSettings.tuning),
        ),
    },
    isEngineReady: () => engineReady,
    tickMs: config.speedLimitTickMs,
  });
  speedLimitEffective = () => speedLimitService.getEffective();
  speedLimitService.start();

  const mediaService = createMediaService({
    directoryPolicy: {
      defaultDir: config.downloadDir,
      allowedDirs: config.allowedDirs,
    },
    taskStore: createJsonMediaTaskStore(
      path.join(config.dataDir, 'media-tasks.json'),
    ),
    segmentEngine: createHttpSegmentEngine({
      guardUrl: async (url) => {
        await assertSafeMediaUrl(url);
      },
    }),
    onFinished: (task) => {
      void persistMediaTerminal(
        {
          recordHistory: (dto) => core.recordHistoryTask(dto),
          emitNotification: (notice) => historyStore.emitNotification(notice),
        },
        task,
      ).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        logWarn(`媒体任务终态写入失败：${message}`);
      });
    },
  });
  /** 插件根目录，供清理服务限定边界 */
  const pluginBaseDir = path.join(config.dataDir, 'plugins');
  /** 残留清理生效配置 */
  const cleanupSettings = {
    enabled: config.cleanupEnabled ?? DEFAULT_CLEANUP_ENABLED,
    retentionDays:
      config.cleanupRetentionDays ?? DEFAULT_CLEANUP_RETENTION_DAYS,
    intervalMs: config.cleanupIntervalMs ?? DEFAULT_CLEANUP_INTERVAL_MS,
  };
  const pluginManager = createHeadlessPluginManager({
    baseDir: pluginBaseDir,
    notify: (pluginId, event) => {
      const now = Date.now();
      const title = event.title.trim() || `插件通知：${pluginId}`;
      void historyStore.emitNotification({
        sourceKey: buildAggregatedNoticeKey(
          'plugin',
          `${pluginId}:${title}`,
          now,
        ),
        category: 'plugin',
        severity: event.level ?? 'info',
        title,
        body: event.body,
        gid: '',
        createTime: now,
      });
    },
  });
  /** 残留清理服务，兜底清理过期临时文件与包 */
  const cleanupService = createResidualCleanupService({
    config: {
      enabled: cleanupSettings.enabled,
      retentionMs: cleanupSettings.retentionDays * 24 * 60 * 60 * 1000,
      intervalMs: cleanupSettings.intervalMs,
      downloadDirs: config.allowedDirs,
      logFile: config.logFile ?? '',
      pluginBaseDir,
      tempRoot: os.tmpdir(),
      tempPrefix: MEDIA_TEMP_PREFIX,
    },
    listActiveMediaTempDirs: () =>
      mediaService.listActiveTempDirs?.() ?? [],
    listActiveControlProtection: () => collectActiveControlProtection(rpc),
    listInstalledPackageDirs: () =>
      pluginManager.list().map((plugin) => plugin.record.packageDir),
  });
  const finalizeJournal = createFinalizeJournal(
    path.join(config.dataDir, 'plugin-finalize-journal.json'),
  );
  recoverFinalizeJournal(finalizeJournal);
  terminalState.handler = async (task) => {
    if (task.status !== 'complete' && task.status !== 'error') {
      return null;
    }
    const snapshot = {
      gid: task.gid,
      name: task.name,
      status: task.status,
      dir: task.dir,
      filePath: task.files[0]?.path ?? '',
      infoHash: task.infoHash ?? '',
      totalLength: task.totalLength,
      completedLength: task.completedLength,
      errorCode: task.errorCode,
      errorMessage: task.errorMessage,
      createdAt: 0,
    };
    try {
      const result =
        task.status === 'error'
          ? await pluginManager.dispatchOnError({
              task: snapshot,
              filePath: snapshot.filePath,
              error: {
                code: task.errorCode,
                message: task.errorMessage,
              },
            })
          : await pluginManager.dispatchAfterComplete({
              task: snapshot,
              filePath: snapshot.filePath,
            });
      const renamed = applyFinalizeRenameToTask(
        task,
        result.context.filePath,
        finalizeJournal,
      );
      if (!renamed.applied && renamed.reason) {
        logWarn(`终态重命名跳过：${renamed.reason}`);
      }
      return renamed.task;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logWarn(`插件终态钩子执行失败：${message}`);
      return task;
    }
  };

  const storageService = createStorageService({
    engine: createAria2StorageEngine(rpc),
    torrentStore,
    policy: {
      defaultDir: config.downloadDir,
      allowedDirs: config.allowedDirs,
    },
    journal: createStorageJournal({
      filePath: path.join(config.dataDir, 'aria2', 'storage-journal.json'),
    }),
    verificationStore: createTaskVerificationStore({
      filePath: path.join(config.dataDir, 'aria2', 'bt-verification.json'),
    }),
  });
  try {
    await storageService.recoverInterrupted();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logWarn(`恢复存储操作失败：${message}`);
  }

  const bridge = await createBridgeRuntime({ config, core });
  const app = createApp({
    config,
    core,
    trackers: trackerService,
    auth: { operatorToken, deviceTokens, pairing },
    bridge,
    nat: natService,
    geoip: geoipService,
    speedLimit: speedLimitService,
    media: mediaService,
    plugins: pluginManager,
    storage: storageService,
    nas: nasRuntime,
  });
  const server = tls ? createHttpsServer(tls, app) : createHttpServer(app);
  bridge?.attach(server);

  if (nasRuntime) {
    await prepareNasSocket(config.nas.socketPath);
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => {
        reject(error);
      };
      server.once('error', onError);
      server.listen(config.nas.socketPath, () => {
        server.off('error', onError);
        resolve();
      });
    });
    await secureNasSocket(
      config.nas.socketPath,
      config.nas.socketGroup,
    );
  } else {
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => {
        reject(error);
      };
      server.once('error', onError);
      server.listen(config.port, config.host, () => {
        server.off('error', onError);
        resolve();
      });
    });
  }

  const historyTimer = setInterval(() => {
    void core.captureHistory().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      logError(`采集下载历史失败：${message}`);
    });
  }, config.historyPollMs);
  historyTimer.unref();
  void core.captureHistory().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    logError(`采集下载历史失败：${message}`);
  });

  if (nasRuntime) {
    logInfo(
      `listening on unix:${config.nas.socketPath} (${config.nas.platform})`,
    );
  } else {
    logInfo(
      `listening on ${tls ? 'https' : 'http'}://${config.host}:${config.port}`,
    );
  }
  logInfo(`aria2 rpc: ${config.aria2RpcUrl}`);
  logInfo(`download dir: ${config.downloadDir}`);
  logInfo(`history file: ${config.historyFile}`);
  if (config.logFile) {
    logInfo(`log file: ${config.logFile}`);
  }
  if (nasRuntime) {
    logInfo(`nas auth mode: ${config.nas.mode}`);
  } else if (!config.authToken) {
    logInfo('auth token 未设置，仅允许本机访问');
  } else if (operatorSource === 'file') {
    logInfo(`operator token file: ${operatorFilePath}`);
  }
  logInfo(
    `残留清理: 启用=${cleanupSettings.enabled}，保留=${cleanupSettings.retentionDays} 天，` +
      `间隔=${Math.round(cleanupSettings.intervalMs / 1000)} 秒`,
  );
  cleanupService.start();
  void cleanupService.run('startup');

  const shutdown = createShutdownOrchestrator({
    timeoutMs: 8000,
    onForceExit: () => {
      forceKillActiveProcesses();
      if (nasRuntime) {
        rmSync(config.nas.socketPath, { force: true });
      }
    },
    steps: [
      {
        name: 'close-mdxp-streams',
        run: () => {
          closeMdxpEventStreams();
        },
      },
      {
        name: 'close-http-server',
        run: async () => {
          await closeServer(server);
        },
      },
      {
        name: 'close-bridge',
        run: () => {
          bridge?.close();
        },
      },
      {
        name: 'stop-timers',
        run: () => {
          clearInterval(historyTimer);
          clearInterval(engineTimer);
          trackerScheduler?.stop();
          cleanupService.stop();
          natMapping.close();
          geoipService.stop();
          speedLimitService.stop();
        },
      },
      {
        name: 'cleanup-residual',
        run: async () => {
          /** 关闭前清理限时执行，避免阻塞退出 */
          await Promise.race([
            cleanupService.run('shutdown'),
            new Promise<void>((resolve) => {
              const timer = setTimeout(resolve, 1500);
              timer.unref();
            }),
          ]);
        },
      },
      {
        name: 'capture-history',
        run: async () => {
          await core.captureHistory();
        },
      },
      {
        name: 'flush-terminal-journal',
        run: () => {
          terminalJournal.compact();
          terminalJournal.flush();
        },
      },
      {
        name: 'stop-aria2-rpc',
        run: () => {
          rpc.close();
        },
      },
      {
        name: 'dispose-plugins',
        run: () => {
          pluginManager.dispose();
        },
      },
      {
        name: 'dispose-media',
        run: async () => {
          await mediaService.dispose();
        },
      },
      {
        name: 'dispose-storage',
        run: () => {
          storageService.dispose();
        },
      },
      {
        name: 'flush-history-store',
        run: async () => {
          await historyStore.flush();
        },
      },
      {
        name: 'close-history-store',
        run: () => {
          historyStore.close();
        },
      },
      {
        name: 'remove-nas-socket',
        run: () => {
          if (nasRuntime) {
            rmSync(config.nas.socketPath, { force: true });
          }
        },
      },
    ],
  });

  process.on('SIGINT', () => {
    void shutdown.shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown.shutdown('SIGTERM');
  });
};

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  logError(`启动失败：${message}`);
  process.exit(1);
});
