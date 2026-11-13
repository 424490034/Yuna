/**
 * scopeCore — 守护进程作用域目录与运行时路径推导（纯逻辑，便于单测）。
 *
 * 作用域按项目目录归一化后的哈希划分：同一项目目录无论何种写法都落到同一作用域，
 * 不同项目目录落到不同作用域，避免多窗口/多项目之间的运行时资源互相干扰。
 */
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import * as path from 'node:path';

/** 文件名保留字符（含路径分隔符） */
const RESERVED_SERVICE_NAME_CHARS = '<>:"/\\|?*';

/** 服务名清洗后的占位名 */
const FALLBACK_SERVICE_NAME = 'unnamed';

/** 作用域键长度（十六进制字符数） */
const SCOPE_KEY_LENGTH = 16;

/** 运行时目录下的服务根目录名 */
const SERVICES_DIR_NAME = 'daemons';

/** 运行时目录下的客户端根目录名 */
const CLIENTS_DIR_NAME = 'clients';

/** 运行时目录下的凭据文件名 */
const TOKEN_FILE_NAME = 'token';

/** 运行时目录下的租约文件名 */
const LEASE_FILE_NAME = 'lease';

/** 运行时目录下的端点文件名 */
const ENDPOINT_FILE_NAME = 'endpoint';

/** 运行时目录下的端口文件名 */
const PORT_FILE_NAME = 'port';

/** 作用域内全部运行时路径 */
export type DaemonScopePaths = {
  /** 作用域运行时目录 */
  runtimeDir: string;
  /** 服务运行时根目录 */
  servicesRoot: string;
  /** 客户端运行时根目录 */
  clientsRoot: string;
  /** 作用域凭据文件路径 */
  tokenPath: string;
  /** 单实例租约文件路径 */
  leasePath: string;
  /** 守护进程端点文件路径 */
  endpointPath: string;
  /** 守护进程端口文件路径 */
  portPath: string;
};

/** 规范化项目目录：resolve + realpath（realpath 失败时回落 resolve，不抛错） */
export function canonicalProjectDir(projectDir: string): string {
  // 解析后的绝对路径
  const resolved = path.resolve(projectDir);
  try {
    return realpathSync(resolved);
  } catch (_error) {
    // 忽略 realpath 失败：目录尚未创建时回落为解析后的绝对路径
    return resolved;
  }
}

/** 作用域键：canonicalDir 的 sha256 前 16 位小写十六进制 */
export function computeScopeKey(canonicalDir: string): string {
	// sha256 摘要（十六进制）
	const digest = createHash('sha256').update(canonicalDir, 'utf8').digest('hex');
	return digest.slice(0, SCOPE_KEY_LENGTH);
}

/**
 * 判断目录名是否为作用域键形态。
 * @param name 目录名
 * @returns 是否为 16 位小写十六进制
 */
export function isDaemonScopeKey(name: string): boolean {
	return name.length === SCOPE_KEY_LENGTH && /^[0-9a-f]+$/.test(name);
}

/** 守护进程运行时根目录：<userDataDir>/run/daemons */
export function daemonRuntimeRoot(userDataDir: string): string {
  return path.join(userDataDir, 'run', 'daemons');
}

/** 作用域运行时目录：<root>/<scopeKey> */
export function daemonRuntimeDir(userDataDir: string, canonicalDir: string): string {
  return path.join(daemonRuntimeRoot(userDataDir), computeScopeKey(canonicalDir));
}

/** 服务目录：<runtimeDir>/daemons/<safeName> */
export function daemonServiceDir(runtimeDir: string, name: string): string {
  return path.join(runtimeDir, SERVICES_DIR_NAME, safeServiceName(name));
}

/** 判断字符是否为文件名非法字符（保留字符或控制字符） */
function isIllegalServiceNameChar(char: string): boolean {
  if (RESERVED_SERVICE_NAME_CHARS.includes(char)) {
    return true;
  }
  // 字符码点
  const code = char.codePointAt(0);
  if (code === undefined) {
    return true;
  }
  return code < 0x20 || code === 0x7f;
}

/** 服务名安全化：非法字符替换为下划线，避免路径越界 */
export function safeServiceName(name: string): string {
  // 非法字符替换后的名字
  const replaced = Array.from(name)
    .map((char) => (isIllegalServiceNameChar(char) ? '_' : char))
    .join('');
  // 去除首尾空白与点号后的名字
  const sanitized = replaced.replace(/^[.\s]+/, '').replace(/[.\s]+$/, '').trim();
  if (sanitized.length === 0) {
    return FALLBACK_SERVICE_NAME;
  }
  return sanitized;
}

/** 汇总作用域内全部路径 */
export function resolveScopePaths(input: { userDataDir: string; canonicalDir: string }): DaemonScopePaths {
  // 作用域运行时目录
  const runtimeDir = daemonRuntimeDir(input.userDataDir, input.canonicalDir);
  // 服务运行时根目录
  const servicesRoot = path.join(runtimeDir, SERVICES_DIR_NAME);
  // 客户端运行时根目录
  const clientsRoot = path.join(runtimeDir, CLIENTS_DIR_NAME);
  return {
    runtimeDir,
    servicesRoot,
    clientsRoot,
    tokenPath: path.join(runtimeDir, TOKEN_FILE_NAME),
    leasePath: path.join(runtimeDir, LEASE_FILE_NAME),
    endpointPath: path.join(runtimeDir, ENDPOINT_FILE_NAME),
    portPath: path.join(runtimeDir, PORT_FILE_NAME),
  };
}
