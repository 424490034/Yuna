import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEBUG_READY_RELATIVE,
  ENDPOINT_FILE_RELATIVE,
  ENV,
} from './constants.js';
import {
  extractStoreEntry,
  readEndpointFile,
  readJsonFile,
} from './config.js';

// 生成可能的应用 userData 目录（按优先级）
export function getUserDataDirs({
  env = process.env,
  platform = process.platform,
  home = os.homedir(),
} = {}) {
  const dirs = [];
  const push = (dir) => {
    if (dir) dirs.push(dir);
  };

  // 显式覆盖优先
  push(env[ENV.userData]);

  if (platform === 'win32') {
    if (env.APPDATA) {
      push(path.join(env.APPDATA, 'Yuna'));
      push(path.join(env.APPDATA, 'yuna'));
      push(path.join(env.APPDATA, 'yuan-platform'));
    }
    if (env.LOCALAPPDATA) {
      push(path.join(env.LOCALAPPDATA, 'Yuna'));
      push(path.join(env.LOCALAPPDATA, 'yuna'));
      push(path.join(env.LOCALAPPDATA, 'yuan-platform'));
    }
  } else if (platform === 'darwin') {
    const base = path.join(home, 'Library', 'Application Support');
    push(path.join(base, 'Yuna'));
    push(path.join(base, 'yuna'));
    push(path.join(base, 'yuan-platform'));
  } else {
    const base = path.join(home, '.config');
    push(path.join(base, 'Yuna'));
    push(path.join(base, 'yuna'));
    push(path.join(base, 'yuan-platform'));
  }

  return [...new Set(dirs)];
}

// 从当前目录向上查找调试就绪文件
function findDebugReadyFile(cwd, fsImpl) {
  let current = path.resolve(cwd);
  for (let depth = 0; depth < 5; depth += 1) {
    const candidate = path.join(current, ...DEBUG_READY_RELATIVE);
    try {
      if (fsImpl.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // 忽略不可访问路径
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return undefined;
}

// 发现应用侧可用的 endpoint 信息
export function discoverAppEndpoint({
  env = process.env,
  platform = process.platform,
  home = os.homedir(),
  cwd = process.cwd(),
  fsImpl = fs,
} = {}) {
  const entries = [];
  const warnings = [];

  for (const dir of getUserDataDirs({ env, platform, home })) {
    // 约定 endpoint 文件
    const endpointFile = path.join(dir, ...ENDPOINT_FILE_RELATIVE);
    try {
      if (fsImpl.existsSync(endpointFile)) {
        const { endpoint } = readEndpointFile(endpointFile, {
          required: false,
          tolerant: true,
          fsImpl,
        });
        if (endpoint) {
          entries.push({ source: 'app-endpoint', file: endpointFile, ...endpoint });
        } else {
          warnings.push(`忽略无效的 endpoint 文件：${endpointFile}`);
        }
      }
    } catch (error) {
      warnings.push(`忽略 endpoint 文件 ${endpointFile}：${error.message}`);
    }

    // electron-store 配置文件
    const storeFile = path.join(dir, 'config.json');
    try {
      if (fsImpl.existsSync(storeFile)) {
        const { value } = readJsonFile(storeFile, {
          required: false,
          tolerant: true,
          fsImpl,
        });
        const storeEntry = value ? extractStoreEntry(value) : undefined;
        if (storeEntry) {
          entries.push({
            source: 'app-store',
            file: storeFile,
            host: '127.0.0.1',
            ...storeEntry,
          });
        }
      }
    } catch (error) {
      warnings.push(`忽略应用配置文件 ${storeFile}：${error.message}`);
    }
  }

  // 调试模式就绪文件
  const debugFile = findDebugReadyFile(cwd, fsImpl);
  if (debugFile) {
    try {
      const { value } = readJsonFile(debugFile, {
        required: false,
        tolerant: true,
        fsImpl,
      });
      const port = Number(value?.servePort);
      if (Number.isInteger(port) && port > 0 && port <= 65535) {
        entries.push({
          source: 'debug-ready',
          file: debugFile,
          host: '127.0.0.1',
          port,
        });
      }
    } catch (error) {
      warnings.push(`忽略调试就绪文件 ${debugFile}：${error.message}`);
    }
  }

  return { entries, warnings };
}
