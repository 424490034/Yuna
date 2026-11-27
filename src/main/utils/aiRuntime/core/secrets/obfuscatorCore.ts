/**
 * 密钥脱敏器（obfuscate / replace 双模式）
 *
 * 口径：
 * - `obfuscate`：以 HMAC(key, value) 生成稳定占位，可逆；占位跨会话稳定；
 * - `replace`：单向替换为固定标记，不可逆；
 * - 入站还原只认本实例生成的占位，用户/工具原文中的伪造占位不会被还原。
 */
import { createHmac } from 'node:crypto';
import { redactCredentialPrefixes } from '../credentialPrefixCore';
import {
  compileSecretRegex,
  secretRegexReplacement,
  type SecretRegexSpec,
} from './secretRegexCore';

/** 半截凭证前缀的不可逆占位（不进入还原表） */
export const CREDENTIAL_PREFIX_PLACEHOLDER = '<secret:credential-prefix>';

/** 脱敏模式 */
export type SecretTransformMode = 'obfuscate' | 'replace';

/** 脱敏开关（含关闭态） */
export type SecretTransformSetting = SecretTransformMode | 'off';

/** 脱敏开关环境变量 */
export const SECRET_TRANSFORM_ENV = 'YUAN_SECRET_TRANSFORM';

/**
 * 解析脱敏开关
 *
 * @param env 环境变量（缺省取进程环境）
 * @param options 设置域开关（hideSecrets 为真时按 obfuscate 生效）
 * @returns 开关（非法值按关闭处理）
 */
export function resolveSecretTransformSetting(
  env: NodeJS.ProcessEnv = process.env,
  options?: { hideSecrets?: boolean },
): SecretTransformSetting {
  const raw = (env[SECRET_TRANSFORM_ENV] ?? '').trim().toLowerCase();
  if (raw === 'obfuscate' || raw === 'replace') {
    return raw;
  }
  if (options?.hideSecrets === true) {
    return 'obfuscate';
  }
  return 'off';
}

/** 密钥条目 */
export interface SecretObfuscatorSecret {
  /** 名称（用于占位可读性） */
  name: string;
  /** 明文值 */
  value: string;
  /** 正则规则（存在时按规则脱敏，value 仅作去重签名） */
  regex?: SecretRegexSpec;
}

/** 构造选项 */
export interface SecretObfuscatorOptions {
  /** 模式 */
  mode: SecretTransformMode;
  /** 密钥条目 */
  secrets: readonly SecretObfuscatorSecret[];
  /** 占位密钥（十六进制） */
  key: string;
  /** 最小脱敏长度（缺省 12） */
  minLength?: number;
  /** 半截凭证前缀脱敏（默认关；开启后对已知前缀的不完整凭据也脱敏） */
  redactPrefixes?: boolean;
}

/** 脱敏器 */
export interface SecretObfuscator {
  /** 模式 */
  readonly mode: SecretTransformMode;
  /** 本实例生成的占位（供流式还原识别半帧） */
  readonly placeholders: readonly string[];
  /** 出站变换 */
  transform(text: string): string;
  /** 入站还原（replace 模式为空操作） */
  restore(text: string): string;
}

/** 缺省最小脱敏长度 */
const DEFAULT_MIN_LENGTH = 12;

/** 占位标签清洗：仅保留小写字母、数字与连字符 */
function sanitizeLabel(name: string): string {
  const label = name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return label || 'secret';
}

/** 生成稳定摘要 */
function digest(key: string, value: string): string {
  return createHmac('sha256', key).update(value).digest('hex').slice(0, 16);
}

/**
 * 创建密钥脱敏器
 *
 * @param options 选项
 * @returns 脱敏器
 */
export function createSecretObfuscator(options: SecretObfuscatorOptions): SecretObfuscator {
  const minLength = options.minLength ?? DEFAULT_MIN_LENGTH;
  /** 占位 → 原文（仅还原本实例生成的占位） */
  const restoreMap = new Map<string, string>();
  /** 脱敏条目（按值长度降序，避免短值先替换长值） */
  const mappings: Array<{ value: string; replacement: string }> = [];
  /** 正则规则（命中文本不可还原，只做脱敏） */
  const regexMappings: Array<{ regex: RegExp; replacement: string }> = [];
  const placeholders: string[] = [];

  for (const secret of options.secrets) {
    // info 正则规则：按规则命中替换，不进入可逆还原表
    if (secret.regex) {
      const compiled = compileSecretRegex(secret.regex);
      if (compiled) {
        const replacement =
          typeof secret.regex.replacement === 'string'
            ? secret.regex.replacement
            : options.mode === 'replace'
              ? secretRegexReplacement({ ...secret.regex, mode: 'replace' }, secret.name)
              : secretRegexReplacement({ ...secret.regex, mode: 'obfuscate' }, secret.name);
        regexMappings.push({ regex: compiled.regex, replacement });
      }
      continue;
    }
    const value = secret.value.trim();
    if (value.length < minLength) {
      continue;
    }
    const label = sanitizeLabel(secret.name);
    if (options.mode === 'replace') {
      mappings.push({ value, replacement: `[REDACTED:${label}]` });
      continue;
    }
    const placeholder = `<secret:${label}:${digest(options.key, value)}>`;
    if (restoreMap.has(placeholder)) {
      continue;
    }
    restoreMap.set(placeholder, value);
    placeholders.push(placeholder);
    mappings.push({ value, replacement: placeholder });
  }
  mappings.sort((a, b) => b.value.length - a.value.length);

  return {
    mode: options.mode,
    placeholders,
    transform: (text) => {
      let output = text;
      for (const mapping of mappings) {
        if (output.includes(mapping.value)) {
          output = output.split(mapping.value).join(mapping.replacement);
        }
      }
      // info 已知值替换后按正则规则命中脱敏（与静态脱敏同口径）
      for (const mapping of regexMappings) {
        output = output.replace(mapping.regex, () => mapping.replacement);
      }
      // info 完整值替换后再扫半截前缀：不完整凭据无已知明文，只做不可逆脱敏
      if (options.redactPrefixes === true) {
        output = redactCredentialPrefixes(output, CREDENTIAL_PREFIX_PLACEHOLDER).text;
      }
      return output;
    },
    restore: (text) => {
      if (options.mode !== 'obfuscate' || restoreMap.size === 0) {
        return text;
      }
      let output = text;
      for (const [placeholder, value] of restoreMap) {
        if (output.includes(placeholder)) {
          output = output.split(placeholder).join(value);
        }
      }
      return output;
    },
  };
}
