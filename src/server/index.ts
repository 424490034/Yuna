import { rmSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import path from 'node:path';
import { createApp } from './app';
import { createDeviceTokenStore } from './auth/deviceTokenStore';
import { provisionOperatorToken } from './auth/operatorToken';
import { createPairingService } from './auth/pairing';
import { loadTlsConfig } from './auth/tls';
import { loadServerConfig } from './config';
import type { TaskDto } from './core/types';
import { Aria2DownloadCore } from './core/downloadCore';
import { Aria2RpcClient } from './core/aria2RpcClient';
import { ensureDirectoryExists } from './core/directoryPolicy';
import { createDefaultSettings, type ServerSettings } from './core/settings';
import { GeoIpService } from './core/geoip';
import {
  assertSafeMediaUrl,
  createHttpSegmentEngine,
  createJsonMediaTaskStore,
  createMediaService,
} from './core/media';
import { createHeadlessPluginManager } from './core/plugins';
import {
  HeadlessNatMapping,
  NatService,
  type NatEnginePorts,
} from './core/nat';
import {
  SpeedLimitService,
  normalizeSpeedLimitSettings,
} from './core/speedLimit';
import { NatDiagnosticsStore } from '../main/utils/aria2/natDiagnostics/persistence';
import { createHistoryStore } from './history/historyStore';
import { createShutdownOrchestrator } from './lifecycle';
import { logError, logInfo, logWarn } from './logger';
import { createSettingsStore } from './settings/settingsStore';
import { loadNoticePolicy } from './notice/policy';
import { createBridgeRuntime } from './bridgeSecure';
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

  let enginePorts: NatEnginePorts = {
    btPort: 6881,
    dhtPort: 6881,
    engineRunning: false,
  };
  let engineReady = false;
  const terminalState: {
    handler?: (task: TaskDto) => void;
  } = {};
  const core = new Aria2DownloadCore({
    rpc,
    policy: {
      defaultDir: config.downloadDir,
      allowedDirs: config.allowedDirs,
    },
    allowedSchemes: config.allowedSchemes,
    maxTasksPerAdd: config.maxTasksPerAdd,
    settingsStore,
    historyStore,
    maxHistory: config.maxHistory,
    onSettingsChange: (settings) => {
      currentSettings = settings;
      applyNoticePolicy(settings);
    },
    onTerminalTask: (task) => terminalState.handler?.(task),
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
    } catch {
      enginePorts = { ...enginePorts, engineRunning: false };
      engineReady = false;
    }
  };
  void refreshEngineState();
  const engineTimer = setInterval(() => {
    void refreshEngineState();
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
      const next = normalizeSpeedLimitSettings({
        ...currentSettings.speedLimit,
        ...patch,
      });
      currentSettings = { ...currentSettings, speedLimit: next };
      void core.updateSettings({ speedLimit: next }).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        logError(`保存限速设置失败：${message}`);
      });
      return next;
    },
    rpc: {
      changeGlobalOption: (options) => rpc.changeGlobalOption(options),
    },
    isEngineReady: () => engineReady,
    tickMs: config.speedLimitTickMs,
  });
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
  });
  const pluginManager = createHeadlessPluginManager({
    baseDir: path.join(config.dataDir, 'plugins'),
  });
  terminalState.handler = (task) => {
    if (task.status !== 'complete' && task.status !== 'error') {
      return;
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
    const report = (error: unknown): void => {
      const message = error instanceof Error ? error.message : String(error);
      logWarn(`插件终态钩子执行失败：${message}`);
    };
    if (task.status === 'error') {
      void pluginManager
        .dispatchOnError({
          task: snapshot,
          filePath: snapshot.filePath,
          error: {
            code: task.errorCode,
            message: task.errorMessage,
          },
        })
        .catch(report);
      return;
    }
    void pluginManager
      .dispatchAfterComplete({
        task: snapshot,
        filePath: snapshot.filePath,
      })
      .catch(report);
  };

  const bridge = await createBridgeRuntime({ config, core });
  const app = createApp({
    config,
    core,
    auth: { operatorToken, deviceTokens, pairing },
    bridge,
    nat: natService,
    geoip: geoipService,
    speedLimit: speedLimitService,
    media: mediaService,
    plugins: pluginManager,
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
  if (nasRuntime) {
    logInfo(`nas auth mode: ${config.nas.mode}`);
  } else if (!config.authToken) {
    logInfo('auth token 未设置，仅允许本机访问');
  } else if (operatorSource === 'file') {
    logInfo(`operator token file: ${operatorFilePath}`);
  }

  const shutdown = createShutdownOrchestrator({
    timeoutMs: 5000,
    steps: [
      {
        name: 'stop-timers',
        run: () => {
          clearInterval(historyTimer);
          clearInterval(engineTimer);
        },
      },
      {
        name: 'stop-nat',
        run: () => {
          natMapping.close();
        },
      },
      {
        name: 'stop-geoip',
        run: () => {
          geoipService.stop();
        },
      },
      {
        name: 'stop-speed-limit',
        run: () => {
          speedLimitService.stop();
        },
      },
      {
        name: 'close-bridge',
        run: () => {
          bridge?.close();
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
        run: () => {
          mediaService.dispose();
        },
      },
      {
        name: 'capture-history',
        run: async () => {
          await core.captureHistory();
        },
      },
      {
        name: 'close-http-server',
        run: async () => {
          await new Promise<void>((resolve, reject) => {
            server.close((error) => {
              if (error) {
                reject(error);
                return;
              }
              resolve();
            });
          });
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
