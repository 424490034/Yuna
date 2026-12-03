/**
 * cordisBaseBundlePatch — 官方 dsh-base bundle 的 patch 数据源解析。
 *
 * 对齐官方组合模型：官方宿主的服务清单不是宿主代码，而是 bundle patch 数据
 * （dsh-base 的 cordis.patch.yml：`- insert: [{id, name, config?, disabled?}]`）。
 * 本模块把该数据读入并解析为可挂载行：disabled 支持 `!!js` 表达式（官方语义为
 * 在 loader ctx 上求值，本宿主以受限 get 白名单求值）。
 *
 * 后续接线（Include 服务）消费本模块输出，服务面即随官方包升级自动演进。
 */
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { parseDocument } from 'yaml';

import { aiLogger } from '../../../../logger';

/** 本模块文件的 require 构造器（按包名定位官方数据源） */
const requireFromHere = createRequire(__filename);

/** `!!js` 表达式节点包装（YAML 自定义 tag 的解析产物） */
class CordisJsExpr {
  /** 表达式源码（对 loader ctx 求值） */
  constructor(public readonly source: string) {}
}

/** 行内 disabled 求值可用的服务键白名单（宿主已提供的能力键） */
const EVALUABLE_SERVICE_KEYS = new Set(['profileContext']);

/**
 * 求值 `!!js` disabled 表达式（官方语义：对 loader ctx 求值）
 *
 * @param source 表达式源码
 * @returns 求值结果（布尔语义）
 */
function evaluateCordisJsExpr(source: string): boolean {
  // info 数据源为官方 npm 包内受信清单；受限 ctx 仅暴露 get 白名单
  const ctx = { get: (key: string) => EVALUABLE_SERVICE_KEYS.has(key) };
  const fn = new Function('ctx', `"use strict"; return (${source});`);
  return Boolean(fn(ctx));
}

/** 单个组合行（已解析） */
export interface CordisBundlePatchRow {
  /** 行 id（用户层 patch 按 id 寻址；settings ns = entry id） */
  id: string;
  /** 模块地址（裸包名，可带子路径） */
  name: string;
  /** 配置（官方默认值随数据给出） */
  config?: Record<string, unknown>;
  /** 是否禁用（`!!js` 已求值） */
  disabled: boolean;
}

/**
 * 从指定包目录读 patch 行（导出供测试 fixture 使用）
 *
 * @param packageDir 官方包目录
 * @returns 组合行数组
 */
export function readBundlePatchRowsFromDir(packageDir: string): CordisBundlePatchRow[] {
  // info patch 文件位于包根 cordis.patch.yml（官方 bundle 包内数据）
  const patchPath = path.join(packageDir, 'cordis.patch.yml');
  if (!fs.existsSync(patchPath)) {
    return [];
  }
  const raw = fs.readFileSync(patchPath, 'utf8');
  // info parseDocument：解析告警收集在 doc 内（不外刷 console），仅消费 toJS 结果
  const doc = parseDocument(raw, {
    // info 自定义 `!!js` tag：保留表达式源码，供 disabled 求值
    tags: [
      {
        tag: 'tag:yaml.org,2002:js',
        collection: 'scalar',
        default: false,
        resolve: (value: string) => new CordisJsExpr(value),
      },
    ],
  });
  const body = doc.toJS() as Array<{ insert?: Array<Record<string, unknown>> }>;
  const rows: CordisBundlePatchRow[] = [];
  for (const patch of body ?? []) {
    for (const entry of patch.insert ?? []) {
      const id = typeof entry.id === 'string' ? entry.id : '';
      const name = typeof entry.name === 'string' ? entry.name : '';
      if (id === '' || name === '') {
        continue;
      }
      const disabledRaw = entry.disabled;
      const disabled = disabledRaw === true
        || (disabledRaw instanceof CordisJsExpr && evaluateCordisJsExpr(disabledRaw.source));
      rows.push({
        id,
        name,
        ...(entry.config !== undefined && entry.config !== null && typeof entry.config === 'object'
          ? { config: structuredClone(entry.config) as Record<string, unknown> }
          : {}),
        disabled,
      });
    }
  }
  return rows;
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
    aiLogger.warn(
      `[ide-plugin] dsh-base patch 解析失败（组合行回落空集）: ${error instanceof Error ? error.message : String(error)}`,
    );
    return [];
  }
}
