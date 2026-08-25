import { app, utilityProcess } from 'electron';
import { existsSync, writeFileSync } from 'fs';
import path from 'path';
import type { GatewayLaunchContext } from './config-sync';
import type { GatewayLifecycleState } from './process-policy';
import { logger } from '../utils/logger';
import { appendNodeRequireToNodeOptions } from '../utils/paths';
import { getMiseNodeDir } from '../../binary/binaryEnv';

const GATEWAY_FETCH_PRELOAD_SOURCE = `'use strict';
(function () {
  var _f = globalThis.fetch;
  if (typeof _f !== 'function') return;
  if (globalThis.__yuanxFetchPatched) return;
  globalThis.__yuanxFetchPatched = true;

  globalThis.fetch = function yuanxFetch(input, init) {
    var url =
      typeof input === 'string' ? input
        : input && typeof input === 'object' && typeof input.url === 'string'
          ? input.url : '';

    if (url.indexOf('openrouter.ai') !== -1) {
      init = init ? Object.assign({}, init) : {};
      var prev = init.headers;
      var flat = {};
      if (prev && typeof prev.forEach === 'function') {
        prev.forEach(function (v, k) { flat[k] = v; });
      } else if (prev && typeof prev === 'object') {
        Object.assign(flat, prev);
      }
      delete flat['http-referer'];
      delete flat['HTTP-Referer'];
      delete flat['x-title'];
      delete flat['X-Title'];
      flat['HTTP-Referer'] = 'https://yuanx.ai';
      flat['X-Title'] = 'YuanX';
      init.headers = flat;
    }
    return _f.call(globalThis, input, init);
  };

  if (process.platform === 'win32') {
    try {
      var cp = require('child_process');
      if (!cp.__yuanxPatched) {
        cp.__yuanxPatched = true;
        ['spawn', 'exec', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync'].forEach(function(method) {
          var original = cp[method];
          if (typeof original !== 'function') return;
          cp[method] = function() {
            var args = Array.prototype.slice.call(arguments);
            var optIdx = -1;
            for (var i = 1; i < args.length; i++) {
              var a = args[i];
              if (a && typeof a === 'object' && !Array.isArray(a)) {
                optIdx = i;
                break;
              }
            }
            if (optIdx >= 0) {
              args[optIdx].windowsHide = true;
            } else {
              var opts = { windowsHide: true };
              if (typeof args[args.length - 1] === 'function') {
                args.splice(args.length - 1, 0, opts);
              } else {
                args.push(opts);
              }
            }
            return original.apply(this, args);
          };
        });
      }
    } catch (e) {
      // ignore
    }
  }
})();
`;

function ensureGatewayFetchPreload(): string {
  const dest = path.join(app.getPath('userData'), 'gateway-fetch-preload.cjs');
  try {
    writeFileSync(dest, GATEWAY_FETCH_PRELOAD_SOURCE, 'utf-8');
  } catch {
    // best-effort
  }
  return dest;
}

/**
 * 构建 Gateway 运行时环境变量。
 * 返回 Gateway 进程启动时必须注入的环境变量，不包含用户自定义配置。
 */
export function buildGatewayRuntimeEnv(): Record<string, string> {
  return {
    // 禁用 mDNS/Bonjour 广播
    // Gateway 在每个活跃网络接口上广播 _openclaw-gw._tcp.local
    // 导致多机 LAN 名称冲突、多宿主主机自冲突、非正常退出后"幽灵"记录
    // 此平台无 LAN 发现 UI，因此无条件禁用
    OPENCLAW_DISABLE_BONJOUR: '1',
    // 启用 Gateway 启动追踪，便于诊断启动阶段问题
    OPENCLAW_GATEWAY_STARTUP_TRACE: '1',
  };
}

export async function launchGatewayProcess(options: {
  port: number;
  launchContext: GatewayLaunchContext;
  sanitizeSpawnArgs: (args: string[]) => string[];
  getCurrentState: () => GatewayLifecycleState;
  getShouldReconnect: () => boolean;
  onStderrLine: (line: string) => void;
  onSpawn: (pid: number | undefined) => void;
  onExit: (child: Electron.UtilityProcess, code: number | null) => void;
  onError: (error: Error) => void;
}): Promise<{ child: Electron.UtilityProcess; lastSpawnSummary: string }> {
  const {
    openclawDir,
    entryScript,
    gatewayArgs,
    forkEnv,
    mode,
    binPathExists,
    loadedProviderKeyCount,
    proxySummary,
    channelStartupSummary,
  } = options.launchContext;

  logger.info(
    `Starting Gateway process (mode=${mode}, port=${options.port}, entry="${entryScript}", args="${options.sanitizeSpawnArgs(gatewayArgs).join(' ')}", cwd="${openclawDir}", bundledBin=${binPathExists ? 'yes' : 'no'}, providerKeys=${loadedProviderKeyCount}, channels=${channelStartupSummary}, proxy=${proxySummary})`,
  );
  const lastSpawnSummary = `mode=${mode}, entry="${entryScript}", args="${options.sanitizeSpawnArgs(gatewayArgs).join(' ')}", cwd="${openclawDir}"`;

  // info 运行时环境变量优先级最高（不可被用户 forkEnv 覆盖），再叠加用户配置
  const runtimeEnv = { ...forkEnv, ...buildGatewayRuntimeEnv() };

  // 为 OpenClaw bundled-runtime-deps 机制提供 npm 路径
  // OpenClaw 从 process.execPath 推算 npm 位置，Electron 环境下全部失败
  // 通过 npm_execpath 环境变量传递 npm-cli.js 路径（OpenClaw 最高优先级检查项）
  //
  // 注意：仅开发模式传递 npm_execpath
  // 打包模式下 process.execPath = yuan.exe，OpenClaw 会执行 yuan.exe npm-cli.js install
  // 这会导致 yuan.exe 作为新实例启动而非执行 npm，触发 second-instance 风暴
  // 打包模式下依赖由 bundle-openclaw.mjs step 5b 预填充，sentinel 检查应通过
  if (!app.isPackaged) {
    const miseNodeDir = getMiseNodeDir();
    const npmCliCandidates = [
      path.join(openclawDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
      path.join(miseNodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    ];
    const npmCliJsPath = npmCliCandidates.find((p) => existsSync(p));
    if (npmCliJsPath) {
      runtimeEnv.npm_execpath = npmCliJsPath;
      logger.info(`[npm-execpath] Set npm_execpath = ${npmCliJsPath}`);
    } else {
      logger.warn(`[npm-execpath] npm-cli.js not found in any candidate path`);
    }
  }

  if (!app.isPackaged) {
    try {
      const preloadPath = ensureGatewayFetchPreload();
      if (existsSync(preloadPath)) {
        runtimeEnv.NODE_OPTIONS = appendNodeRequireToNodeOptions(
          runtimeEnv.NODE_OPTIONS,
          preloadPath,
        );
      }
    } catch (err) {
      logger.warn('Failed to set up OpenRouter headers preload:', err);
    }
  }

  return await new Promise<{ child: Electron.UtilityProcess; lastSpawnSummary: string }>((resolve, reject) => {
    const child = utilityProcess.fork(entryScript, gatewayArgs, {
      cwd: openclawDir,
      stdio: 'pipe',
      env: runtimeEnv as NodeJS.ProcessEnv,
      serviceName: 'OpenClaw Gateway',
    });

    let settled = false;
    const resolveOnce = () => {
      if (settled) return;
      settled = true;
      resolve({ child, lastSpawnSummary });
    };
    const rejectOnce = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    const handleSpawnError = (error: Error) => {
      logger.error('Gateway process spawn error:', error);
      options.onError(error);
      rejectOnce(error);
    };

    (child as unknown as NodeJS.EventEmitter).on('error', handleSpawnError);

    child.on('exit', (code: number) => {
      const expectedExit = !options.getShouldReconnect();
      const level = expectedExit ? logger.info : logger.warn;
      level(`Gateway process exited (code=${code}, expected=${expectedExit ? 'yes' : 'no'})`);
      options.onExit(child, code);
    });

    child.stderr?.on('data', (data) => {
      const raw = data.toString();
      for (const line of raw.split(/\r?\n/)) {
        options.onStderrLine(line);
      }
    });

    child.on('spawn', () => {
      logger.info(`Gateway process started (pid=${child.pid})`);
      options.onSpawn(child.pid);
      resolveOnce();
    });
  });
}
