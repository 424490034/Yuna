import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { createApp } from './app';
import { createDeviceTokenStore } from './auth/deviceTokenStore';
import { provisionOperatorToken } from './auth/operatorToken';
import { createPairingService } from './auth/pairing';
import { loadTlsConfig } from './auth/tls';
import { loadServerConfig } from './config';
import { Aria2DownloadCore } from './core/downloadCore';
import { Aria2RpcClient } from './core/aria2RpcClient';
import { ensureDirectoryExists } from './core/directoryPolicy';
import { createHistoryStore } from './history/historyStore';
import { logError, logInfo } from './logger';
import { createSettingsStore } from './settings/settingsStore';
import { createBridgeRuntime } from './bridgeSecure';
import { closeMdxpEventStreams } from './mdxp/sse';

/**
 * 启动 Headless Server
 */
const main = async (): Promise<void> => {
  const config = loadServerConfig();
  await ensureDirectoryExists(config.downloadDir);

  const operator = provisionOperatorToken({
    dataDir: config.dataDir,
    bindLoopback: config.bindLoopback,
    env: { ...process.env, YUNA_OPERATOR_TOKEN_FILE: config.operatorTokenFile },
  });
  config.authToken = operator.token;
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
  });

  if (await settingsStore.exists()) {
    try {
      const saved = await settingsStore.read();
      await core.updateSettings(saved);
      logInfo(`settings applied: ${config.settingsFile}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logError(`应用已保存设置失败：${message}`);
    }
  }

  const bridge = await createBridgeRuntime({ config, core });
  const app = createApp({
    config,
    core,
    auth: { operatorToken: operator.token, deviceTokens, pairing },
    bridge,
  });
  const server = tls ? createHttpsServer(tls, app) : createHttpServer(app);
  bridge?.attach(server);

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

  logInfo(`listening on ${tls ? 'https' : 'http'}://${config.host}:${config.port}`);
  logInfo(`aria2 rpc: ${config.aria2RpcUrl}`);
  logInfo(`download dir: ${config.downloadDir}`);
  logInfo(`history file: ${config.historyFile}`);
  if (!config.authToken) {
    logInfo('auth token 未设置，仅允许本机访问');
  } else if (operator.source === 'file') {
    logInfo(`operator token file: ${operator.filePath}`);
  }

  /**
   * 关闭 HTTP 服务
   * @param signal 结束信号
   */
  const shutdown = (signal: string): void => {
    logInfo(`received ${signal}, shutting down`);
    clearInterval(historyTimer);
    // info 先收尾事件流：SSE 长连接不结束会拖住 server.close 直到强制超时
    closeMdxpEventStreams();
    bridge?.close();
    server.close((error) => {
      if (error) {
        logError(error.message);
        process.exit(1);
        return;
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
};

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  logError(`启动失败：${message}`);
  process.exit(1);
});
