/**
 * cordisBaseBundlePatch — 官方 dsh-base bundle 的 patch 数据源解析。
 *
 * 保持一致官方组合模型：官方宿主的服务清单不是宿主代码，而是 bundle patch 数据
 * （dsh-base 的 cordis.patch.yml：`- insert: [{id, name, config?, disabled?}]`）。
 * 本模块把该数据读入并解析为组合行。
 *
 * `!!js` 表达式语义与官方 loader 一致：保留为 `{ __jsExpr }` 标记原样透传，
 * 由 Loader 在条目 fiber 的 cordis ctx 上求值（`with (ctx) eval`）——
 * `ctx.get(...)`、服务键标识符、`process` 等均按官方语义可用。
 * 本模块不做任何受限求值。
 */
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { parseDocument, type Document } from 'yaml';

import { aiLogger } from '../../../../logger';

/** 本模块文件的 require 构造器（按包名定位官方数据源） */
const requireFromHere = createRequire(__filename);

/** `!!js` 表达式标记（与官方 Loader/Include 的序列化形态同形） */
export interface CordisJsExprMarker {
  /** 表达式源码（Loader 在条目 ctx 上求值） */
  __jsExpr: string;
}

/** 单个组合行（已解析；`!!js` 节点保留为标记对象） */
export interface CordisBundlePatchRow {
  /** 行 id（用户层 patch 按 id 寻址；settings ns = entry id） */
  id: string;
  /** 模块地址（裸包名，可带子路径） */
  name: string;
  /** 配置（官方默认值随数据给出；`!!js` 为标记对象；组行可为子行数组） */
  config?: Record<string, unknown> | unknown[];
  /** 是否禁用（布尔或 `!!js` 标记，求值归 Loader） */
  disabled?: boolean | CordisJsExprMarker;
  /** 是否为组行（Loader 语义：config 必须是子行数组） */
  group?: boolean;
  /** 行级服务依赖（官方 `inject`，等待服务可用后再激活） */
  inject?: string[];
  /** 行级服务隔离标签（官方 `isolate`） */
  isolate?: Record<string, string | boolean>;
}

/**
 * 判断值是否为 `!!js` 表达式标记（与官方 loader isJsExpr 同形）
 *
 * @param value 待判定的值
 * @returns 是否为表达式标记
 */
export function isCordisJsExprMarker(value: unknown): value is CordisJsExprMarker {
  return Boolean(value) && typeof value === 'object' && typeof (value as { __jsExpr?: unknown }).__jsExpr === 'string';
}

/**
 * 判断值是否为普通对象（非数组、非 null）
 *
 * @param value 待判定的值
 * @returns 是否为普通对象
 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 解析 bundle patch 文档（官方 Include 同参；导出供行级开关写侧复用节点编辑）。
 *
 * @param raw patch 文件原始文本
 * @param options 写侧格式保留：`!!js` 标量保留原始字符串（默认转 `{__jsExpr}` 标记，
 *   该形态经 `doc.toString()` 往返会破坏为 `[object Object]`，节点编辑必须传 true）
 * @returns YAML Document（保留注释与格式，支持节点级改写）
 */
export function parseBundlePatchDocument(raw: string, options: { keepTaggedScalarRaw?: boolean } = {}): Document {
  return parseDocument(raw, {
    // info 与官方 Include 同参：core schema + customTags（yaml v2 的自定义 tag 选项名）
    // info 注意：ScalarTag 不带 collection —— yaml 2.9 按名匹配标量 tag 的条件是 !tag.collection
    schema: 'core',
    customTags: [
      {
        tag: 'tag:yaml.org,2002:js',
        default: false,
        resolve: options.keepTaggedScalarRaw ? (value: string) => value : (value: string) => ({ __jsExpr: value }),
      },
    ],
  });
}

/**
 * 从指定 patch 文件读组合行（导出供用户插件 dsh.bundle.patch 层与测试使用）
 *
 * @param patchPath patch 清单绝对路径
 * @returns 组合行数组
 */
export function readBundlePatchRowsFromFile(patchPath: string): CordisBundlePatchRow[] {
  if (!fs.existsSync(patchPath)) {
    return [];
  }
  const raw = fs.readFileSync(patchPath, 'utf8');
  // info parseDocument：解析告警收集在 doc 内（不外刷 console），仅消费 toJS 结果
  const doc = parseBundlePatchDocument(raw);
  const body: unknown = doc.toJS();
  // info 根节点不是数组（如对象/标量/空文档）视为无插入行，避免对非可迭代值展开
  if (!Array.isArray(body)) {
    return [];
  }
  const rows: CordisBundlePatchRow[] = [];
  for (const patch of body) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      continue;
    }
    const insert = (patch as { insert?: unknown }).insert;
    // info insert 非数组时跳过该层，不中断其余层
    if (!Array.isArray(insert)) {
      continue;
    }
    for (const entry of insert) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        continue;
      }
      const record = entry as Record<string, unknown>;
      const id = typeof record.id === 'string' ? record.id : '';
      const name = typeof record.name === 'string' ? record.name : '';
      if (id === '' || name === '') {
        continue;
      }
      const disabledRaw = record.disabled;
      const disabled = typeof disabledRaw === 'boolean' || isCordisJsExprMarker(disabledRaw)
        ? (disabledRaw as boolean | CordisJsExprMarker)
        : undefined;
      const group = entry.group === true ? true : undefined;
      const inject = Array.isArray(entry.inject)
        ? entry.inject.filter((name: unknown): name is string => typeof name === 'string')
        : undefined;
      const isolate = isPlainRecord(entry.isolate)
        ? (entry.isolate as Record<string, string | boolean>)
        : undefined;
      rows.push({
        id,
        name,
        ...(record.config !== undefined && record.config !== null && typeof record.config === 'object'
          ? { config: structuredClone(record.config) as Record<string, unknown> | unknown[] }
          : {}),
        ...(disabled !== undefined ? { disabled } : {}),
        ...(group !== undefined ? { group } : {}),
        ...(inject !== undefined ? { inject } : {}),
        ...(isolate !== undefined ? { isolate } : {}),
      });
    }
  }
  return rows;
}

/**
 * 从指定包目录读 patch 行（导出供测试 fixture 使用）
 *
 * @param packageDir 官方包目录
 * @returns 组合行数组
 */
export function readBundlePatchRowsFromDir(packageDir: string): CordisBundlePatchRow[] {
  // info patch 文件位于包根 cordis.patch.yml（官方 bundle 包内数据）
  return readBundlePatchRowsFromFile(path.join(packageDir, 'cordis.patch.yml'));
}

/**
 * 读取官方 dsh-base bundle 的组合行（包未安装或无 patch 数据时空集）
 *
 * @returns 组合行数组
 */
export function readBaseBundlePatchRows(): CordisBundlePatchRow[] {
  let packageDir: string;
  try {
    packageDir = path.dirname(requireFromHere.resolve('@deepseek-ai/dsh-base/package.json'));
  } catch (error) {
    aiLogger.warn(
      `[ide-plugin] dsh-base 数据源不可解析（组合行回落空集）: ${error instanceof Error ? error.message : String(error)}`,
    );
    return [];
  }
  try {
    return readBundlePatchRowsFromDir(packageDir);
  } catch (error) {
    aiLayerLogParseFailure('dsh-base', error);
    return [];
  }
}

/**
 * 解析 bundle patch 解析失败的告警（统一前缀与措辞）
 *
 * @param source 数据源名
 * @param error 异常
 */
function aiLayerLogParseFailure(source: string, error: unknown): void {
  aiLogger.warn(
    `[ide-plugin] ${source} patch 解析失败（组合行回落空集）: ${error instanceof Error ? error.message : String(error)}`,
  );
}
