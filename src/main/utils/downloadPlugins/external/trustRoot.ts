import { readFileSync } from 'node:fs';
import path from 'node:path';
import builtinTrustAnchor from '../../../../../resources/download-plugins/trusted-keys.json';
import { getElectronRuntime } from '../../electronRuntime';
import { parseTrustedKeys, type TrustedPluginKey } from './trustKeys';

// Headless 进程没有 Electron，打包状态按非打包处理
const { app } = getElectronRuntime() as typeof import('electron');

/** 开发环境受控覆盖环境变量名 */
export const TRUST_ROOT_OVERRIDE_ENV = 'YUNA_DOWNLOAD_PLUGIN_TRUSTED_KEYS';

/** 可信密钥文件最大字节数 */
const MAX_TRUST_ROOT_BYTES = 64 * 1024;

/** 信任根来源 */
export type PluginTrustRootSource =
  | 'builtin'
  | 'development-override'
  | 'injected';

/** 信任根解析状态 */
export interface PluginTrustRootStatus {
  /** 解析结果 */
  status: 'ok' | 'missing' | 'invalid';
  /** 信任根来源 */
  source: PluginTrustRootSource;
  /** 已加载密钥标识 */
  keyIds: string[];
  /** 失败原因 */
  error?: string;
}

/** 信任根解析结果 */
export interface TrustRootResolution extends PluginTrustRootStatus {
  /** 已加载可信公钥 */
  keys: TrustedPluginKey[];
}

/** 信任根解析参数 */
export interface ResolveTrustRootOptions {
  /** 是否打包环境，默认读取 Electron 状态 */
  packaged?: boolean;
  /** 开发环境覆盖文件，默认读取环境变量 */
  overridePath?: string | null;
  /** 内置信任锚原始数据 */
  builtinRaw?: unknown;
  /** 文件读取实现 */
  readFile?: (file: string) => string;
}

/** 判断是否打包运行 */
export const isPackagedRuntime = (): boolean => {
  try {
    return app?.isPackaged === true;
  } catch {
    return false;
  }
};

/** 构造失败结果 */
const failure = (
  status: 'missing' | 'invalid',
  source: PluginTrustRootSource,
  error: string,
): TrustRootResolution => ({
  status,
  source,
  keyIds: [],
  keys: [],
  error,
});

/** 解析原始信任根数据 */
const parseRaw = (
  raw: unknown,
  source: PluginTrustRootSource,
): TrustRootResolution => {
  if (raw === null || raw === undefined) {
    return failure('missing', source, '信任根缺失');
  }
  try {
    const keys = parseTrustedKeys(raw);
    if (keys.length === 0) {
      return failure('invalid', source, '信任根不包含任何可信密钥');
    }
    return {
      status: 'ok',
      source,
      keyIds: keys.map((key) => key.keyId),
      keys,
    };
  } catch (error) {
    return failure(
      'invalid',
      source,
      error instanceof Error ? error.message : String(error),
    );
  }
};

/** 读取开发环境受控覆盖文件 */
const readOverride = (
  overridePath: string,
  readFile: (file: string) => string,
): TrustRootResolution => {
  if (!path.isAbsolute(overridePath)) {
    return failure(
      'invalid',
      'development-override',
      '开发环境信任根覆盖必须使用绝对路径，禁止 cwd 回退',
    );
  }
  let text: string;
  try {
    text = readFile(overridePath);
  } catch {
    return failure(
      'missing',
      'development-override',
      `信任根文件不存在或不可读：${overridePath}`,
    );
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_TRUST_ROOT_BYTES) {
    return failure(
      'invalid',
      'development-override',
      '信任根文件体积超过限制',
    );
  }
  try {
    return parseRaw(JSON.parse(text) as unknown, 'development-override');
  } catch {
    return failure(
      'invalid',
      'development-override',
      '信任根文件不是合法 JSON',
    );
  }
};

/**
 * 解析插件信任根
 * 打包环境仅使用构建期内置信任锚；开发环境允许显式绝对路径覆盖；
 * 任何缺失、损坏或非绝对路径均失败关闭，且不回退到 cwd。
 * @param options 解析参数
 * @returns 信任根解析结果
 */
export const resolveTrustRoot = (
  options: ResolveTrustRootOptions = {},
): TrustRootResolution => {
  const packaged = options.packaged ?? isPackagedRuntime();
  if (!packaged) {
    const overridePath = (
      options.overridePath ??
      process.env[TRUST_ROOT_OVERRIDE_ENV] ??
      ''
    ).trim();
    if (overridePath) {
      return readOverride(
        overridePath,
        options.readFile ?? ((file) => readFileSync(file, 'utf8')),
      );
    }
  }
  return parseRaw(
    options.builtinRaw ?? (builtinTrustAnchor as unknown),
    'builtin',
  );
};

/** 读取当前信任根状态 */
export const loadTrustRootStatus = (): PluginTrustRootStatus => {
  const resolution = resolveTrustRoot();
  return {
    status: resolution.status,
    source: resolution.source,
    keyIds: resolution.keyIds,
    error: resolution.error,
  };
};

/**
 * 读取可信插件公钥
 * @returns 可信公钥；失败关闭时返回空数组
 */
export const loadTrustedPluginKeys = (): TrustedPluginKey[] =>
  resolveTrustRoot().keys;

/** 构造注入信任根状态 */
export const injectedTrustRoot = (
  keys: TrustedPluginKey[],
): TrustRootResolution => ({
  status: 'ok',
  source: 'injected',
  keyIds: keys.map((key) => key.keyId),
  keys,
});
