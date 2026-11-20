/**
 * Tiny 模型目录校验核心：目录模式、条目数量、重复键与整体结果组装。
 */

import { validateTinyModelCatalogEntry } from './tinyModelCatalogEntryValidationCore';
import {
  MAX_TINY_MODEL_CATALOG_ENTRIES,
  TINY_MODEL_CATALOG_SCHEMA_VERSION,
  type TinyModelCatalog,
  type TinyModelCatalogEntry,
  type TinyModelCatalogIssue,
  type TinyModelCatalogValidation,
} from './tinyModelCatalogTypes';

/**
 * 校验模型目录结构、条目与重复键。
 * @param raw 原始目录
 * @returns 校验结果
 */
export function validateTinyModelCatalog(raw: unknown): TinyModelCatalogValidation {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      ok: false,
      catalog: null,
      issues: [{ path: '', code: 'invalid-root', message: '目录不是对象' }],
    };
  }
  /** 原始目录对象 */
  const value = raw as Record<string, unknown>;
  if (value.schemaVersion !== TINY_MODEL_CATALOG_SCHEMA_VERSION) {
    return {
      ok: false,
      catalog: null,
      issues: [{ path: 'schemaVersion', code: 'unsupported-schema', message: '目录模式版本不支持' }],
    };
  }
  if (
    !Array.isArray(value.entries) ||
    value.entries.length === 0 ||
    value.entries.length > MAX_TINY_MODEL_CATALOG_ENTRIES
  ) {
    return {
      ok: false,
      catalog: null,
      issues: [{ path: 'entries', code: 'empty-catalog', message: '目录条目数量非法' }],
    };
  }
  /** 校验后的条目 */
  const entries: TinyModelCatalogEntry[] = [];
  /** 问题列表 */
  const issues: TinyModelCatalogIssue[] = [];
  /** 已出现的键与版本 */
  const seen = new Set<string>();
  value.entries.forEach((item, index) => {
    /** 单条校验结果 */
    const result = validateTinyModelCatalogEntry(item, index);
    if (!result.entry) {
      if (result.issue) {
        issues.push(result.issue);
      }
      return;
    }
    /** 条目唯一键 */
    const identity = `${result.entry.key}@${result.entry.version}`;
    if (seen.has(identity)) {
      issues.push({
        path: `entries[${index}].key`,
        code: 'duplicate-entry',
        message: `重复的模型键与版本: ${identity}`,
      });
      return;
    }
    seen.add(identity);
    entries.push(result.entry);
  });
  if (issues.length > 0) {
    return { ok: false, catalog: null, issues };
  }
  /** 校验后的目录 */
  const catalog: TinyModelCatalog = { schemaVersion: TINY_MODEL_CATALOG_SCHEMA_VERSION, entries };
  return { ok: true, catalog, issues: [] };
}
