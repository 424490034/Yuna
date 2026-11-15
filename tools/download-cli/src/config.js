import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONFIG_FILE_NAME } from './constants.js';
import { configError } from './errors.js';

// 返回当前用户主目录
export function getHomeDir() {
  return os.homedir();
}

// 返回默认用户配置文件路径
export function getDefaultConfigPath(home = getHomeDir()) {
  return path.join(home, CONFIG_FILE_NAME);
}

// 原子写入用户配置，POSIX 权限收紧为 0600
export function writeConfigFile(filePath, config) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, {
      mode: 0o600,
    });
    fs.renameSync(temporary, filePath);
    fs.chmodSync(filePath, 0o600);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

// 读取并解析 JSON 文件，支持缺省/容错模式
export function readJsonFile(
  filePath,
  { required = false, tolerant = false, fsImpl = fs } = {},
) {
  let raw;
  try {
    raw = fsImpl.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') {
      if (required) {
        throw configError(`配置文件不存在：${filePath}`, { cause: error });
      }
      return { exists: false, value: undefined };
    }
    if (tolerant) {
      return { exists: true, value: undefined, error };
    }
    throw configError(`无法读取配置文件 ${filePath}：${error.message}`, { cause: error });
  }

  try {
    return { exists: true, value: JSON.parse(raw) };
  } catch (error) {
    if (tolerant) {
      return { exists: true, value: undefined, error };
    }
    throw configError(`配置文件不是合法 JSON：${filePath}`, { cause: error });
  }
}

// 解析端口号，支持数字和数字字符串
export function parsePort(value, label, { required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) {
      throw configError(`${label} 缺失`);
    }
    return undefined;
  }
  const port = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw configError(`${label} 无效：${value}（应为 1-65535）`);
  }
  return port;
}

// 校验协议字段
function normalizeProtocol(value, label) {
  if (value === undefined || value === null || value === '') return undefined;
  const protocol = String(value).trim().toLowerCase();
  if (protocol !== 'http' && protocol !== 'https') {
    throw configError(`${label} 无效：${value}（仅支持 http/https）`);
  }
  return protocol;
}

// 规范化 endpoint 对象
function normalizeEndpoint(value, { source, requirePort }) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw configError(`${source} 格式无效：应为 JSON 对象`);
  }
  const host =
    typeof value.host === 'string' && value.host.trim()
      ? value.host.trim()
      : undefined;
  const token = typeof value.token === 'string' ? value.token : undefined;
  const protocol = normalizeProtocol(value.protocol, `${source} 的 protocol`);
  const port = parsePort(value.port, `${source} 的 port`, { required: requirePort });
  return { host, port, token, protocol };
}

// 读取用户 CLI 配置文件
export function readConfigFile(filePath, { required = false, tolerant = false, fsImpl = fs } = {}) {
  const result = readJsonFile(filePath, { required, tolerant, fsImpl });
  if (!result.exists || !result.value) {
    return { exists: result.exists, config: {} };
  }

  const raw = result.value;
  const config = normalizeEndpoint(raw, {
    source: `配置文件 ${filePath}`,
    requirePort: false,
  });

  // endpointFile 相对配置文件所在目录解析
  if (typeof raw.endpointFile === 'string' && raw.endpointFile.trim()) {
    const value = raw.endpointFile.trim();
    config.endpointFile = path.isAbsolute(value)
      ? value
      : path.resolve(path.dirname(filePath), value);
  }

  return { exists: true, config };
}

// 读取应用约定 endpoint 文件
export function readEndpointFile(filePath, { required = false, tolerant = false, fsImpl = fs } = {}) {
  const result = readJsonFile(filePath, { required, tolerant, fsImpl });
  if (!result.exists || !result.value) {
    return { exists: result.exists, endpoint: undefined };
  }
  const endpoint = normalizeEndpoint(result.value, {
    source: `endpoint 文件 ${filePath}`,
    requirePort: true,
  });
  return { exists: true, endpoint };
}

// 从 electron-store 配置中提取端口和 token
export function extractStoreEntry(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  let port;
  try {
    port = parsePort(value.LOCAL_SERVE_PORT, 'LOCAL_SERVE_PORT', { required: false });
  } catch {
    port = undefined;
  }

  const token =
    typeof value.TOKEN === 'string' && value.TOKEN.trim() ? value.TOKEN.trim() : undefined;

  if (port === undefined && !token) {
    return undefined;
  }
  return { port, token };
}

// 检查含 token 的配置文件权限，返回提示文本
export function checkConfigPermissions(
  filePath,
  { platform = process.platform, hasToken = false, fsImpl = fs } = {},
) {
  if (!filePath || !hasToken) {
    return undefined;
  }

  // Windows 上无法通过 mode 判断 ACL，仅给出通用提示
  if (platform === 'win32') {
    return `无法在 Windows 上校验 ${filePath} 的 ACL，请确保仅当前用户可读。`;
  }

  let stat;
  try {
    stat = fsImpl.statSync(filePath);
  } catch {
    return undefined;
  }

  const mode = typeof stat.mode === 'number' ? stat.mode : 0;
  if ((mode & 0o077) !== 0) {
    return `配置文件 ${filePath} 权限过宽，建议执行 chmod 600。`;
  }
  return undefined;
}
