/**
 * 项目密钥配置加载（<projectDir>/.yuna/secrets.yml）
 *
 * 口径：
 * - 复用本仓既有 `.yuna/` 目录约定，条目数组支持 plain 与 regex 两类规则；
 * - plain 收集明文值，regex 编译为可执行规则（默认 v/unicodeSets，失败回退 u）；
 * - 文件缺失按无条目处理；YAML 解析失败安全降级，且告警不携带任何配置内容。
 */

import * as fs from 'node:fs';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';

import {
  compileSecretRegex,
  secretRegexSignature,
  type SecretRegexMode,
  type SecretRegexSpec,
} from '../../core/secrets/secretRegexCore';

/** 明文值最短长度（与运行期脱敏门槛一致） */
const MIN_PROJECT_SECRET_LENGTH = 12;

/** 加载出的密钥条目（结构兼容运行期脱敏条目） */
export interface ProjectSecretEntry {
  /** 占位名称 */
  name: string;
  /** 去重值：plain 为明文，regex 为合成签名 */
  value: string;
  /** 正则规则（仅 regex 条目存在） */
  regex?: SecretRegexSpec;
}

/** 加载告警（不含配置内容） */
export interface ProjectSecretsWarning {
  /** 告警码 */
  code: 'parse-error' | 'invalid-shape' | 'invalid-entry' | 'invalid-regex';
  /** 可读说明（不含配置内容） */
  message: string;
}

/** 加载结果 */
export interface ProjectSecretsResult {
  /** 解析出的密钥条目 */
  entries: ProjectSecretEntry[];
  /** 降级告警 */
  warnings: ProjectSecretsWarning[];
}

/**
 * 项目密钥配置文件路径。
 * @param projectDir 项目根目录
 * @returns 配置文件绝对路径
 */
export function projectSecretsFilePath(projectDir: string): string {
  return path.join(projectDir, '.yuna', 'secrets.yml');
}

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 归一 friendlyName：仅保留字母数字与连字符 */
function normalizeName(value: unknown): string {
  if (typeof value !== 'string') {
    return 'project-secret';
  }
  const name = value.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return name || 'project-secret';
}

/** 解析命中模式（非法值回退 obfuscate） */
function normalizeMode(value: unknown): SecretRegexMode {
  return value === 'replace' ? 'replace' : 'obfuscate';
}

/** 解析单条规则（非法条目降级告警，不抛错） */
function parseRule(
  raw: unknown,
  index: number,
  warnings: ProjectSecretsWarning[],
): ProjectSecretEntry[] {
  if (!isRecord(raw)) {
    warnings.push({ code: 'invalid-entry', message: `第 ${index + 1} 条规则不是对象，已跳过` });
    return [];
  }
  const type = raw.type;
  if (type !== 'plain' && type !== 'regex') {
    warnings.push({ code: 'invalid-entry', message: `第 ${index + 1} 条规则类型非法，已跳过` });
    return [];
  }
  const content =
    typeof raw.content === 'string'
      ? raw.content
      : typeof raw.pattern === 'string'
        ? raw.pattern
        : '';
  if (content.trim().length === 0) {
    warnings.push({ code: 'invalid-entry', message: `第 ${index + 1} 条规则缺少内容，已跳过` });
    return [];
  }
  const name = normalizeName(raw.friendlyName);
  if (type === 'plain') {
    const value = content.trim();
    if (value.length < MIN_PROJECT_SECRET_LENGTH) {
      // info 短值误伤率高，按运行期门槛跳过
      return [];
    }
    return [{ name, value }];
  }
  const spec: SecretRegexSpec = {
    pattern: content,
    ...(typeof raw.flags === 'string' ? { flags: raw.flags } : {}),
    ...(typeof raw.replacement === 'string' ? { replacement: raw.replacement } : {}),
    mode: normalizeMode(raw.mode),
  };
  if (!compileSecretRegex(spec)) {
    warnings.push({ code: 'invalid-regex', message: `第 ${index + 1} 条正则无法编译，已跳过` });
    return [];
  }
  return [{ name, value: secretRegexSignature(spec), regex: spec }];
}

/**
 * 读取并解析项目密钥配置。
 * @param projectDir 项目根目录
 * @returns 条目与告警（文件缺失为空结果）
 */
export function loadProjectSecrets(projectDir: string): ProjectSecretsResult {
  const file = projectSecretsFilePath(projectDir);
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    // info 文件缺失或不可读按无条目处理
    return { entries: [], warnings: [] };
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch {
    // info 解析失败只给告警码，绝不输出配置内容或原文
    return {
      entries: [],
      warnings: [{ code: 'parse-error', message: '项目密钥配置解析失败，已跳过' }],
    };
  }
  if (parsed === null || parsed === undefined) {
    return { entries: [], warnings: [] };
  }
  if (!Array.isArray(parsed)) {
    return {
      entries: [],
      warnings: [{ code: 'invalid-shape', message: '项目密钥配置须为数组，已跳过' }],
    };
  }
  const entries: ProjectSecretEntry[] = [];
  const warnings: ProjectSecretsWarning[] = [];
  const items = parsed as unknown[];
  items.forEach((raw, index) => {
    for (const entry of parseRule(raw, index, warnings)) {
      entries.push(entry);
    }
  });
  return { entries, warnings };
}
