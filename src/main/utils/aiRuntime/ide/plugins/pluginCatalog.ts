/**
 * pluginCatalog — 插件清单正式校验与市场目录条目归一。
 *
 * 口径：
 * - 自有 async.plugin.json 采用严格字段校验，缺 name 或字段类型错误直接判定非法；
 * - 市场条目 source 支持 `./`、裸名、`git:`、http(s) URL 与 npm 源（tgz 直链 / name@version）；
 * - 同名条目按大小写不敏感去重（先到先得），非法/不可解释源逐条拒绝并记录原因。
 */
import path from 'node:path';

import { KNOWN_CONTRIBUTION_FIELDS } from './pluginContributionExtended';
import { parsePluginIntegritySpec } from './pluginIntegrityCore';
import { registrySpecError } from './pluginNpmSource';
import type { MarketplacePluginEntry } from './pluginInstall';

/** 清单校验结果 */
export interface PluginManifestValidation {
  /** 是否通过 */
  ok: boolean;
  /** 错误列表（ok=false 时非空） */
  errors: string[];
}

/** 插件 id 合法形态（目录名或显式 id） */
const PLUGIN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** 是否为普通对象 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 非空字符串 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** 判断字符串源是否可解释（相对目录、裸名、git: 或 http(s) URL） */
export function isResolvablePluginStringSource(source: string): boolean {
  const trimmed = source.trim();
  if (!trimmed) {
    return false;
  }
  if (/^git:/i.test(trimmed) && !/^git:\/\//i.test(trimmed)) {
    return true;
  }
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return true;
  }
  if (path.isAbsolute(trimmed) || /^[a-zA-Z]:[/\\]/.test(trimmed)) {
    return false;
  }
  // info 相对路径不得越出市场根
  return !trimmed.split(/[/\\]/).some((segment) => segment === '..');
}

/** 判断对象型 source 是否可解释并返回错误（可解释返回 null） */
function objectSourceError(source: Record<string, unknown>): string | null {
  const kind = typeof source.source === 'string' ? source.source.trim() : '';
  switch (kind) {
    case 'github':
      return isNonEmptyString(source.repo) ? null : 'github 源缺少 repo';
    case 'git':
    case 'url':
      return isNonEmptyString(source.url) ? null : `${kind} 源缺少 url`;
    case 'git-subdir': {
      if (!isNonEmptyString(source.url) || !isNonEmptyString(source.path)) {
        return 'git-subdir 源缺少 url 或 path';
      }
      const subdir = source.path.trim();
      if (path.isAbsolute(subdir) || /^[a-zA-Z]:[/\\]/.test(subdir) || subdir.split(/[/\\]/).some((s) => s === '..')) {
        return 'git-subdir path 越出仓库根';
      }
      return null;
    }
    case 'npm': {
      // info npm 源：tgz 直链 URL 或 registry 包 spec（惰性字符白名单，与物化层共用校验）
      const spec = typeof source.spec === 'string' ? source.spec.trim() : '';
      if (!spec) {
        return 'npm 源缺少 spec';
      }
      if (!/^https?:\/\//i.test(spec)) {
        const specError = registrySpecError(spec);
        if (specError) {
          return specError;
        }
      }
      return null;
    }
    case 'pip':
      return `${kind} 源暂不支持`;
    default:
      return `未知 source 类型：${kind || '(空)'}`;
  }
}

/** 校验单个市场条目的源声明（合法返回 null） */
export function marketplaceEntrySourceError(entry: unknown): string | null {
  if (!isPlainObject(entry)) {
    return '条目必须是对象';
  }
  const source = entry.source;
  if (typeof source === 'string') {
    return isResolvablePluginStringSource(source) ? null : `source 不可解释：${source || '(空)'}`;
  }
  if (!isPlainObject(source)) {
    return '缺少 source';
  }
  return objectSourceError(source);
}

/**
 * 正式校验自有插件清单。
 * @param raw 解析后的清单对象
 * @returns 校验结论
 */
export function validatePluginManifest(raw: unknown): PluginManifestValidation {
  if (!isPlainObject(raw)) {
    return { ok: false, errors: ['manifest 必须是对象'] };
  }
  const errors: string[] = [];
  if (!isNonEmptyString(raw.name)) {
    errors.push('manifest.name 缺失或非法');
  }
  if (raw.id !== undefined && (!isNonEmptyString(raw.id) || !PLUGIN_ID_PATTERN.test(raw.id.trim()))) {
    errors.push('manifest.id 非法');
  }
  if (raw.version !== undefined && !isNonEmptyString(raw.version)) {
    errors.push('manifest.version 必须是非空字符串');
  }
  if (raw.description !== undefined && typeof raw.description !== 'string') {
    errors.push('manifest.description 必须是字符串');
  }
  if (raw.contribution !== undefined) {
    if (!isPlainObject(raw.contribution)) {
      errors.push('manifest.contribution 必须是对象');
    } else {
      const contribution = raw.contribution;
      for (const field of Object.keys(contribution)) {
        if (!KNOWN_CONTRIBUTION_FIELDS.has(field)) {
          errors.push(`manifest.contribution.${field} 未知贡献类型`);
        }
      }
      if (contribution.skillsDir !== undefined && !isNonEmptyString(contribution.skillsDir)) {
        errors.push('contribution.skillsDir 必须是非空字符串');
      }
      if (contribution.commands !== undefined) {
        if (!Array.isArray(contribution.commands)) {
          errors.push('contribution.commands 必须是数组');
        } else {
          contribution.commands.forEach((command, index) => {
            if (!isPlainObject(command)) {
              errors.push(`contribution.commands[${index}] 必须是对象`);
              return;
            }
            if (!isNonEmptyString(command.name)) {
              errors.push(`contribution.commands[${index}].name 非法`);
            }
            if (!isNonEmptyString(command.body)) {
              errors.push(`contribution.commands[${index}].body 非法`);
            }
          });
        }
      }
      for (const field of ['tools', 'hooks', 'settings'] as const) {
        if (contribution[field] !== undefined && !Array.isArray(contribution[field])) {
          errors.push(`contribution.${field} 必须是数组`);
        }
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

/** 市场目录条目归一结果 */
export interface PluginCatalogParseResult {
  /** 去重与过滤后的条目 */
  plugins: MarketplacePluginEntry[];
  /** 逐条拒绝/去重原因 */
  errors: string[];
}

/**
 * 解析市场目录条目：拒绝非法源、按名称去重。
 * @param rawPlugins 原始 plugins 数组
 * @returns 归一后的条目与错误
 */
export function parseMarketplaceCatalogPlugins(rawPlugins: unknown): PluginCatalogParseResult {
  const plugins: MarketplacePluginEntry[] = [];
  const errors: string[] = [];
  if (!Array.isArray(rawPlugins)) {
    return { plugins, errors: ['plugins 必须是数组'] };
  }
  const seen = new Set<string>();
  rawPlugins.forEach((entry, index) => {
    if (!isPlainObject(entry)) {
      errors.push(`plugins[${index}]：条目必须是对象`);
      return;
    }
    const name = isNonEmptyString(entry.name) ? entry.name.trim() : '';
    if (!name) {
      errors.push(`plugins[${index}]：name 缺失或非法`);
      return;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) {
      errors.push(`plugins[${index}]：duplicate plugin name "${name}"`);
      return;
    }
    const sourceError = marketplaceEntrySourceError(entry);
    if (sourceError) {
      errors.push(`plugins[${index}]（${name}）：${sourceError}`);
      return;
    }
    if (entry.integrity !== undefined && !parsePluginIntegritySpec(entry.integrity)) {
      errors.push(`plugins[${index}]（${name}）：integrity 必须是 sha256 摘要`);
      return;
    }
    seen.add(key);
    plugins.push(entry as MarketplacePluginEntry);
  });
  return { plugins, errors };
}
