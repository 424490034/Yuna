/**
 * cordisBundleMount — 官方组合行的挂载引擎（块1b 挂载面）。
 *
 * 语义保持一致官方 boot：根 Loader 上逐行 `loader.create({id, name, config, disabled})`，
 * 服务面随组合数据（dsh-base patch + 宿主 overlay）演进，官方新增行零宿主代码。
 *
 * 行内 `!!js` 表达式（disabled/config）由 Loader 官方求值器在条目 fiber 的
 * cordis ctx 上求值（`with (ctx) eval`）：`ctx.get('profileContext')`、
 * 服务键标识符（如 dshHomePath）、`process` 全部按官方语义可用——因此本
 * 引擎要求宿主先提供 profileContext 与 dshHomePath。
 *
 * 崩溃隔离：单行导入/配置失败只落该行 fiber 错误与日志，不阻断其余行，
 * 也不冒泡到宿主启动流程。
 */
import type { Context } from '@deepseek-ai/cordis';

import { aiLogger } from '../../../../../logger';
import { isCordisJsExprMarker, type CordisBundlePatchRow } from '../cordisBaseBundlePatch';
import { readRowDisabledExpr } from './cordisBundleOverlay';

/** Loader 服务面（新版类型面不再声明 ctx.loader，运行时由 Loader 服务提供） */
interface BundleLoaderService {
  /** 创建并挂载条目（options 与官方 EntryOptions 同形，id 可显式指定） */
  create(entry: unknown): Promise<string>;
  /** 等待装载队列收敛 */
  await(): Promise<void>;
  /** 移除条目 */
  remove(id: string): Promise<void>;
}

/** 行挂载结果统计（诊断与验收用） */
export interface CordisBundleMountResult {
  /** 成功创建的行 id 列表 */
  created: string[];
  /** 创建失败的行（id + 原因），失败行不阻断其余行 */
  failed: Array<{ id: string; reason: string }>;
}

/**
 * 读取根 Context 上的 Loader 服务
 *
 * @param ctx cordis Context
 * @returns Loader 服务；未挂载时 undefined
 */
function getBundleLoader(ctx: Context): BundleLoaderService | undefined {
  return (ctx as unknown as { loader?: BundleLoaderService }).loader;
}

/**
 * 逐行挂载官方组合行
 *
 * @param ctx cordis 根 Context（须已挂 Loader / profileContext / dshHomePath）
 * @param rows 组合行（dsh-base + overlay 产物）
 * @returns 挂载结果统计
 */
export async function mountBundleRows(
  ctx: Context,
  rows: readonly CordisBundlePatchRow[],
): Promise<CordisBundleMountResult> {
  const loader = getBundleLoader(ctx);
  if (!loader) {
    throw new Error('cordis loader service not available for bundle rows');
  }
  const result: CordisBundleMountResult = { created: [], failed: [] };
  for (const row of rows) {
    // info 布尔禁用行已在组装期剔除；表达式禁用行原样透传（Loader 求值）
    const disabledExpr = readRowDisabledExpr(row);
    try {
      await loader.create({
        id: row.id,
        name: row.name,
        ...(row.config !== undefined ? { config: row.config } : {}),
        ...(isCordisJsExprMarker(disabledExpr) ? { disabled: disabledExpr } : {}),
      });
      await loader.await();
      result.created.push(row.id);
    } catch (error) {
      // info 崩溃隔离：单行失败不阻断其余行（缺包/配置非法是常态，属数据演进）
      const reason = error instanceof Error ? error.message : String(error);
      result.failed.push({ id: row.id, reason });
      aiLogger.warn(`[cordis] bundle row "${row.id}" (${row.name}) failed to mount: ${reason}`);
    }
  }
  await loader.await().catch(() => undefined);
  aiLogger.info(
    `[cordis] bundle rows mounted (${result.created.length} ok, ${result.failed.length} failed)`
    + (result.failed.length ? `: ${result.failed.map((f) => f.id).join(', ')}` : ''),
  );
  return result;
}

/**
 * 按条目 id 批量卸载行（崩溃隔离：单行失败不阻断其余行）
 *
 * @param ctx cordis 根 Context（须已挂 Loader）
 * @param ids 行 id 列表（此前经 mountBundleRows 挂载的行）
 * @returns 实际卸载的行数
 */
export async function unmountBundleRows(ctx: Context, ids: readonly string[]): Promise<number> {
  const loader = getBundleLoader(ctx);
  if (!loader) {
    return 0;
  }
  let removed = 0;
  for (const id of ids) {
    try {
      await loader.remove(id);
      await loader.await();
      removed += 1;
    } catch (error) {
      // info 崩溃隔离：单行卸载失败只记录（行可能已被宿主主链回收）
      aiLogger.warn(`[cordis] bundle row "${id}" failed to unmount: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return removed;
}
