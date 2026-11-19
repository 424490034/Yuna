import {
  parseTrustedKeys,
  type TrustedPluginKey,
} from '../../../main/utils/downloadPlugins/external/trustKeys';
import type {
  TrustRootResolution,
  TrustRootStatus,
} from './types';

/** 只读内置信任锚 */
export const BUILTIN_TRUST_ANCHOR = Object.freeze({
  version: 1,
  keys: [
    {
      keyId: 'yuna-official-2026-01',
      algorithm: 'ed25519',
      publicKey:
        '-----BEGIN PUBLIC KEY-----\n' +
        'MCowBQYDK2VwAyEAZ4A/ZEfz7vu+qJaOvltgjmUQgZOXox7FG46juKnKPIA=\n' +
        '-----END PUBLIC KEY-----\n',
    },
  ],
});

/** 构造失败结果 */
const failure = (
  status: 'missing' | 'invalid',
  source: 'builtin' | 'injected',
  error: string,
): TrustRootResolution => ({
  status,
  source,
  keyIds: [],
  keys: [],
  error,
});

/**
 * 解析信任锚
 * 仅接受内置只读锚或调用方显式注入的锚，禁止读取文件、环境变量或 cwd
 * @param anchor 原始锚数据
 * @returns 解析结果
 */
const parseAnchor = (
  anchor: unknown,
  source: 'builtin' | 'injected',
): TrustRootResolution => {
  if (anchor === null || anchor === undefined) {
    return failure('missing', source, '信任根缺失');
  }
  try {
    const keys = parseTrustedKeys(anchor);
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

/**
 * 解析 Headless 插件信任根
 * @param options 解析选项
 * @returns 信任根解析结果
 */
export const resolveHeadlessTrustRoot = (
  options: { anchor?: unknown } = {},
): TrustRootResolution => {
  if (options.anchor !== undefined) {
    return parseAnchor(options.anchor, 'injected');
  }
  return parseAnchor(BUILTIN_TRUST_ANCHOR, 'builtin');
};

/**
 * 读取信任根状态
 * @param resolution 解析结果
 * @returns 可公开状态
 */
export const toTrustRootStatus = (
  resolution: TrustRootResolution,
): TrustRootStatus => ({
  status: resolution.status,
  source: resolution.source,
  keyIds: [...resolution.keyIds],
  error: resolution.error,
});

/**
 * 读取可信公钥
 * @param options 解析选项
 * @returns 可信公钥
 */
export const loadHeadlessTrustedKeys = (
  options: { anchor?: unknown } = {},
): TrustedPluginKey[] => resolveHeadlessTrustRoot(options).keys;
