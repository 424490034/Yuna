/**
 * pluginInstallGuardCore — 插件安装/更新守卫纯逻辑。
 *
 * 职责：
 *   1. 插件名称与路径穿越校验（拒绝空值、控制字符、绝对路径、盘符、NUL 与 .. 片段）
 *   2. 安装失败错误码到可读原因映射（旧版本保留语义）
 */
import path from 'node:path';

/** 插件名校验错误码 */
export type PluginNameErrorCode =
  | 'plugin-name-required'
  | 'plugin-name-invalid'
  | 'plugin-name-traversal'
  | 'plugin-name-absolute';

/** 插件名校验结果 */
export type PluginNameValidation =
  | { ok: true; name: string }
  | { ok: false; error: PluginNameErrorCode };

/** 判断字符串是否包含控制字符（含 NUL 与 DEL） */
function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/** 判断名称按分隔符拆分后是否包含 .. 片段 */
function hasTraversalSegment(value: string): boolean {
  return value.split(/[\\/]+/).some((segment) => segment === '..');
}

/** 判断是否为 Windows 盘符形式（含盘符相对路径 C:foo） */
function hasDriveLetter(value: string): boolean {
  return /^[a-zA-Z]:/.test(value);
}

/**
 * 校验插件名安全性。
 * @param raw 原始插件名
 * @returns 校验结果（合法时返回去空白后的名称）
 */
export function validatePluginName(raw: unknown): PluginNameValidation {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'plugin-name-required' };
  }
  const name = raw.trim();
  if (!name) {
    return { ok: false, error: 'plugin-name-required' };
  }
  if (hasControlCharacter(name)) {
    return { ok: false, error: 'plugin-name-invalid' };
  }
  if (
    name.startsWith('\\\\') ||
    name.startsWith('//') ||
    path.isAbsolute(name) ||
    path.win32.isAbsolute(name) ||
    hasDriveLetter(name)
  ) {
    return { ok: false, error: 'plugin-name-absolute' };
  }
  if (hasTraversalSegment(name)) {
    return { ok: false, error: 'plugin-name-traversal' };
  }
  return { ok: true, name };
}

/**
 * 断言插件名安全（非法直接抛出可识别错误码）。
 * @param raw 原始插件名
 * @returns 合法的插件名
 */
export function assertSafePluginName(raw: unknown): string {
  const result = validatePluginName(raw);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.name;
}

/** 已知安装错误码到可读原因映射 */
const PLUGIN_INSTALL_ERROR_REASONS: Readonly<Record<string, string>> = {
  'install-cancelled': '安装已取消，旧版本已保留',
  'plugin-integrity-failed': '插件完整性校验失败，旧版本已保留',
  'plugin-integrity-error': '插件完整性校验异常，旧版本已保留',
  'plugin-integrity-spec-invalid': '插件完整性声明无效，旧版本已保留',
  'plugin-integrity-hash-mismatch': '插件内容摘要不匹配，旧版本已保留',
  'plugin-signature-error': '插件签名校验异常，旧版本已保留',
  'plugin-signature-missing': '插件缺少签名，旧版本已保留',
  'plugin-signature-untrusted': '来源签名未受信任，旧版本已保留',
  'plugin-signature-invalid': '插件签名无效，旧版本已保留',
  'marketplace-not-found': '市场不存在，旧版本已保留',
  'plugin-not-in-marketplace': '市场中未找到该插件，旧版本已保留',
  'marketplace-manifest-unreadable': '市场清单不可读，旧版本已保留',
  'plugin-name-required': '插件名缺失，旧版本已保留',
  'plugin-name-invalid': '插件名包含非法字符，旧版本已保留',
  'plugin-name-traversal': '插件名包含路径穿越，旧版本已保留',
  'plugin-name-absolute': '插件名不能是绝对路径，旧版本已保留',
  'untrusted-marketplace-source': '市场来源未受信任，已跳过自动更新',
  // info 官方 not-bundle 同义码（包已下载但不是插件形态）与 npm 包不存在（全源 404）
  'not-a-plugin-package': '该包未声明 dsh.bundle，不是可管理的插件；请安装 DSH 插件包（bundle），旧版本已保留',
  'plugin-npm-package-not-found': 'npm 上不存在该包（npmmirror 与 npmjs 均无），旧版本已保留',
};

/** 安装错误解析结论 */
export interface PluginInstallErrorDecision {
  /** 原始错误消息 */
  message: string;
  /** 可读失败原因（未知错误与原始消息一致） */
  reason: string;
}

/**
 * 解析安装失败错误：已知错误码映射为可读原因，未知错误保留原文。
 * @param error 捕获到的错误
 * @returns 原始消息与可读原因
 */
export function resolvePluginInstallError(error: unknown): PluginInstallErrorDecision {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const code = message.trim();
  const reason = PLUGIN_INSTALL_ERROR_REASONS[code] ?? message;
  return { message, reason };
}

/**
 * 获取安装失败的可读原因。
 * @param error 捕获到的错误
 * @returns 可读原因
 */
export function describePluginInstallError(error: unknown): string {
  return resolvePluginInstallError(error).reason;
}
