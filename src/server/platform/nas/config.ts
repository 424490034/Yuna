import path from 'node:path';
import { isPathInside } from '../../core/directoryPolicy';
import { isRole, type Role } from '../../auth/roles';
import type { NasAuthMode, NasPlatform, NasServerConfig } from './types';

/** 默认管理员角色 */
const DEFAULT_ADMIN_ROLE: Role = 'admin';

/** 默认普通用户角色 */
const DEFAULT_USER_ROLE: Role = 'downloader';

/** 默认平台查询超时 */
const DEFAULT_TIMEOUT_MS = 5000;

/** 默认 fnOS 网关套接字 */
const DEFAULT_FNOS_GATEWAY_SOCKET = '/var/run/trim_open_gateway_apiscope.socket';

/** 默认 DSM 网关套接字 */
const DEFAULT_SYNOLOGY_GATEWAY_SOCKET = '/run/synoscgi.sock';

/** NAS 配置加载选项 */
export interface LoadNasConfigOptions {
  /** 环境变量 */
  env: NodeJS.ProcessEnv;
  /** 工作目录 */
  cwd: string;
  /** 数据目录 */
  dataDir: string;
}

/**
 * 解析认证模式
 * @param raw 原始值
 * @returns 认证模式
 */
const parseMode = (raw: string | undefined): NasAuthMode => {
  const value = (raw || 'operator').trim().toLowerCase();
  if (value === 'operator' || value === 'synology' || value === 'fnos') {
    return value;
  }
  throw new Error(`YUNA_AUTH_MODE 非法：${raw}`);
};

/**
 * 解析列表，Linux 下同时支持冒号分隔
 * @param raw 原始值
 * @returns 列表
 */
const parseList = (raw: string | undefined): string[] =>
  (raw || '')
    .split(process.platform === 'win32' ? /[,;]/ : /[,;:]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

/**
 * 解析绝对路径
 * @param raw 原始值
 * @param name 变量名
 * @returns 绝对路径，未配置时为空
 */
const parseAbsolutePath = (
  raw: string | undefined,
  name: string,
): string => {
  const value = (raw || '').trim();
  if (!value) {
    return '';
  }
  if (!path.isAbsolute(value) || value.includes('\0')) {
    throw new Error(`${name} 必须为绝对路径：${value}`);
  }
  return path.resolve(value);
};

/**
 * 解析必须存在的绝对路径
 * @param raw 原始值
 * @param name 变量名
 * @returns 绝对路径
 */
const requireAbsolutePath = (
  raw: string | undefined,
  name: string,
): string => {
  const value = parseAbsolutePath(raw, name);
  if (!value) {
    throw new Error(`NAS 模式缺少 ${name}`);
  }
  return value;
};

/**
 * 解析角色
 * @param raw 原始值
 * @param fallback 默认角色
 * @param name 变量名
 * @returns 角色
 */
const parseRole = (
  raw: string | undefined,
  fallback: Role,
  name: string,
): Role => {
  const value = (raw || '').trim();
  if (!value) {
    return fallback;
  }
  if (!isRole(value) || value === 'operator') {
    throw new Error(`${name} 非法：${raw}`);
  }
  return value;
};

/**
 * 解析正整数
 * @param raw 原始值
 * @param fallback 默认值
 * @param name 变量名
 * @returns 正整数
 */
const parsePositiveInt = (
  raw: string | undefined,
  fallback: number,
  name: string,
): number => {
  const value = (raw || '').trim();
  if (!value) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} 非法：${raw}`);
  }
  return parsed;
};

/**
 * 校验套接字位于平台包目录内
 * @param socketPath 套接字路径
 * @param packageDir 包目录
 * @param name 变量名
 */
const assertSocketInside = (
  socketPath: string,
  packageDir: string,
  name: string,
): void => {
  if (!isPathInside(packageDir, socketPath)) {
    throw new Error(`${name} 必须位于平台包目录内：${socketPath}`);
  }
};

/**
 * 加载 NAS 运行配置
 * @param options 选项
 * @returns NAS 配置
 */
export const loadNasServerConfig = (
  options: LoadNasConfigOptions,
): NasServerConfig => {
  const mode = parseMode(options.env.YUNA_AUTH_MODE);
  if (mode === 'operator') {
    return {
      mode,
      platform: null,
      socketPath: '',
      roots: [],
      configFile: path.join(options.dataDir, 'nas-directories.json'),
      adminRole: DEFAULT_ADMIN_ROLE,
      userRole: DEFAULT_USER_ROLE,
      trustedOrigins: parseList(options.env.YUNA_NAS_TRUSTED_ORIGINS),
      timeoutMs: DEFAULT_TIMEOUT_MS,
      gatewaySocket: '',
      socketGroup: '',
    };
  }
  const platform: NasPlatform = mode;
  const socketPath = requireAbsolutePath(
    options.env.YUNA_NAS_SOCKET,
    'YUNA_NAS_SOCKET',
  );
  const roots = parseList(options.env.YUNA_NAS_ROOTS);
  for (const root of roots) {
    if (!path.isAbsolute(root) || root.includes('\0')) {
      throw new Error(`YUNA_NAS_ROOTS 必须为绝对路径：${root}`);
    }
  }
  if (platform === 'synology') {
    const packageDir = parseAbsolutePath(
      options.env.SYNOPKG_PKGVAR,
      'SYNOPKG_PKGVAR',
    );
    if (packageDir) {
      assertSocketInside(socketPath, packageDir, 'YUNA_NAS_SOCKET');
    }
  } else {
    const packageDir = requireAbsolutePath(
      options.env.TRIM_APPDEST,
      'TRIM_APPDEST',
    );
    assertSocketInside(socketPath, packageDir, 'YUNA_NAS_SOCKET');
  }
  const gatewaySocket =
    parseAbsolutePath(
      options.env.YUNA_NAS_GATEWAY_SOCKET,
      'YUNA_NAS_GATEWAY_SOCKET',
    ) ||
    (platform === 'synology'
      ? DEFAULT_SYNOLOGY_GATEWAY_SOCKET
      : DEFAULT_FNOS_GATEWAY_SOCKET);
  const configFile =
    parseAbsolutePath(options.env.YUNA_NAS_CONFIG_FILE, 'YUNA_NAS_CONFIG_FILE') ||
    (platform === 'synology'
      ? path.join(
          options.env.SYNOPKG_PKGVAR?.trim() || options.dataDir,
          'directories.json',
        )
      : path.join(options.dataDir, 'nas-directories.json'));
  const socketGroup = (
    options.env.YUNA_NAS_SOCKET_GROUP ||
    (platform === 'synology' ? 'http' : '')
  ).trim();
  if (
    socketGroup &&
    !/^[1-9]\d*$/.test(socketGroup) &&
    !/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(socketGroup)
  ) {
    throw new Error(`YUNA_NAS_SOCKET_GROUP 非法：${socketGroup}`);
  }
  return {
    mode,
    platform,
    socketPath,
    roots,
    configFile,
    adminRole: parseRole(
      options.env.YUNA_NAS_ADMIN_ROLE,
      DEFAULT_ADMIN_ROLE,
      'YUNA_NAS_ADMIN_ROLE',
    ),
    userRole: parseRole(
      options.env.YUNA_NAS_USER_ROLE,
      DEFAULT_USER_ROLE,
      'YUNA_NAS_USER_ROLE',
    ),
    trustedOrigins: parseList(options.env.YUNA_NAS_TRUSTED_ORIGINS),
    timeoutMs: parsePositiveInt(
      options.env.YUNA_NAS_TIMEOUT_MS,
      DEFAULT_TIMEOUT_MS,
      'YUNA_NAS_TIMEOUT_MS',
    ),
    gatewaySocket,
    socketGroup,
  };
};
