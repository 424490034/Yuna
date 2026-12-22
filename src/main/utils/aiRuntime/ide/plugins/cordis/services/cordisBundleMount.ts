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
import { getSharedPluginState } from '../../sharedPluginState';
import { invalidateBundleRowCaches } from '../../pluginClientRuntimeCache';
import { runInPluginScope } from './cordisServiceHost';

/** Loader 服务面（新版类型面不再声明 ctx.loader，运行时由 Loader 服务提供） */
interface BundleLoaderService {
  /** 创建并挂载条目（options 与官方 EntryOptions 同形，id 可显式指定） */
  create(entry: unknown): Promise<string>;
  /** 等待装载队列收敛 */
  await(): Promise<void>;
  /** 移除条目 */
  remove(id: string): Promise<void>;
  /** 解析条目（读取 fiber 状态；缺省视为不可读） */
  resolve?(id: string): unknown;
  /** 更新条目（配置热更；volatile-only 直写不重启） */
  update?(id: string, patch: { config?: unknown }): Promise<void>;
  /** 枚举条目（官方 EntryTree.entries） */
  entries?(): Iterable<{
    options?: { id?: unknown; name?: unknown };
    update?: (patch: { config?: unknown }) => Promise<void>;
  }>;
}

/**
 * 从 Loader 条目树同步组合行登记（root Include 子行用；替代逐行 create 登记）
 *
 * @param ctx 根 Context
 */
export function syncMountedBundleRowsFromLoader(ctx: Context): void {
  const loader = getBundleLoader(ctx) as BundleLoaderService | undefined;
  if (!loader || typeof loader.entries !== 'function') {
    return;
  }
  const rows: MountedBundleRow[] = [];
  for (const entry of loader.entries()) {
    const id = entry.options?.id;
    const name = entry.options?.name;
    if (typeof id !== 'string' || typeof name !== 'string' || id === '' || name === '') {
      continue;
    }
    if (id === 'include' || name === 'cordis:include') {
      continue;
    }
    rows.push({ id, name });
  }
  mountedRows.clear();
  for (const row of rows) {
    mountedRows.set(row.id, row);
  }
  invalidateBundleRowCaches();
}

/**
 * 组合行 → Loader 条目选项（id/name/config/disabled/group/inject/isolate 逐项透传）
 *
 * 组行语义：`group: true` 时 `config` 是子行数组，子行的 `inject`/`disabled`/`group`
 * 由官方 EntryGroup 自行校验与挂载——宿主只负责把数据原样交给 Loader。
 *
 * @param row 组合行
 * @returns Loader 条目选项
 */
function toLoaderEntry(row: CordisBundlePatchRow): Record<string, unknown> {
  const disabledExpr = readRowDisabledExpr(row);
  return {
    id: row.id,
    name: row.name,
    ...(row.config !== undefined ? { config: row.config } : {}),
    ...(isCordisJsExprMarker(disabledExpr) ? { disabled: disabledExpr } : {}),
    ...(row.group === true ? { group: true } : {}),
    ...(row.inject !== undefined ? { inject: row.inject } : {}),
    ...(row.isolate !== undefined ? { isolate: row.isolate } : {}),
  };
}

/** cordis fiber 激活态（2 = ACTIVE） */
const FIBER_ACTIVE = 2;

/** 行挂载结果统计（诊断与验收用） */
export interface CordisBundleMountResult {
  /** 成功创建的行 id 列表 */
  created: string[];
  /** 创建失败的行（id + 原因），失败行不阻断其余行 */
  failed: Array<{ id: string; reason: string }>;
}

/** 已挂载组合行（官方「扫描 Loader 条目」口径的 client 面发现数据源） */
export interface MountedBundleRow {
  /** 行 id（cordis 条目 id，如 ui-plugin-market） */
  id: string;
  /** 行包名（loader.create 的 name，如 @deepseek-ai/dsh-client-ui-plugin-market） */
  name: string;
  /** 所属组行 id（组内子行记录；顶层行为 undefined） */
  parentId?: string;
}

/** 已挂载组合行注册表（id → 行；跨 chunk 共享单例） */
const mountedRows: Map<string, MountedBundleRow> = getSharedPluginState(
  'cordisBundleMount.mountedRows',
  () => new Map<string, MountedBundleRow>(),
);

/**
 * 登记单行及其全部组子行（官方 Loader 条目树语义：组内子行同样是 Loader 条目，
 * client-modules 扫描条目时覆盖子行声明的 dsh.client 面）
 *
 * @param row 组合行
 * @param parentId 所属组行 id（顶层行 undefined）
 */
function registerMountedRowTree(row: CordisBundlePatchRow, parentId?: string): void {
  mountedRows.set(row.id, {
    id: row.id,
    name: row.name,
    ...(parentId !== undefined ? { parentId } : {}),
  });
  if (row.group === true && Array.isArray(row.config)) {
    for (const child of row.config as CordisBundlePatchRow[]) {
      if (child && typeof child === 'object' && typeof child.id === 'string' && typeof child.name === 'string') {
        registerMountedRowTree(child, row.id);
      }
    }
  }
}

/**
 * 计算某行的全部后代行 id（卸载组行时成对回收子行登记）
 *
 * @param rootId 行 id
 * @returns 后代行 id 列表（不含自身）
 */
function listMountedDescendantIds(rootId: string): string[] {
  const descendants: string[] = [];
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const row of mountedRows.values()) {
      if (row.parentId === current) {
        descendants.push(row.id);
        queue.push(row.id);
      }
    }
  }
  return descendants;
}

/**
 * 列出当前已挂载的组合行（官方 client-modules「宿主半侧扫描已启用的 Loader
 * 条目」语义的数据源；client 面发现按行包名解析 dsh.client 声明）
 *
 * @returns 已挂载行清单（挂载顺序）
 */
export function listMountedBundleRows(): MountedBundleRow[] {
  return [...mountedRows.values()];
}

/** 清空行注册表（cordis runtime dispose 时调用） */
export function resetMountedBundleRows(): void {
  mountedRows.clear();
  invalidateBundleRowCaches();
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
 * 热更单个已挂载组合行的配置（官方 `loader.update` 语义：volatile-only 直写不重启）
 *
 * @param ctx cordis 根 Context（须已挂 Loader）
 * @param rowId 行 id（cordis 条目 id）
 * @param config 新配置（undefined 表示无配置）
 * @returns 是否成功（行未挂载时 false）
 */
export async function updateBundleRowConfig(
  ctx: Context,
  rowId: string,
  config: unknown,
): Promise<boolean> {
  const loader = getBundleLoader(ctx);
  if (!loader) {
    return false;
  }
  let targetEntry: { update?: (patch: { config?: unknown }) => Promise<void> } | undefined;
  try {
    targetEntry = loader.entries
      ? [...loader.entries()].find((entry) => entry.options?.id === rowId)
      : undefined;
  } catch {
    targetEntry = undefined;
  }
  const updateEntry = targetEntry?.update ?? (mountedRows.has(rowId) && typeof loader.update === 'function'
    ? (patch: { config?: unknown }) => loader.update?.(rowId, patch) as Promise<void>
    : undefined);
  if (!updateEntry) {
    return false;
  }
  try {
    await runInPluginScope(rowId, async () => {
      await updateEntry({ ...(config !== undefined ? { config } : {}) });
      await loader.await();
    });
    // info 组合模式：登记行级配置覆盖，避免下一次 recompose 把运行时配置回退为初始层
    const { setHostCompositionRowOverride } = await import('../cordisHostComposition');
    setHostCompositionRowOverride(rowId, config);
    return true;
  } catch (error) {
    aiLogger.warn(
      `[cordis] bundle row "${rowId}" config update failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return false;
  }
}

/** 逐行挂载可选参数 */
export interface CordisBundleMountOptions {
  /** 是否在挂载结束后输出未激活告警（缺省 true；行间存在后续依赖的预行传 false 防误报） */
  quietPending?: boolean;
}

/**
 * 逐行挂载官方组合行
 *
 * @param ctx cordis 根 Context（须已挂 Loader / profileContext / dshHomePath）
 * @param rows 组合行（dsh-base + overlay 产物）
 * @param options 挂载可选参数
 * @returns 挂载结果统计
 */
export async function mountBundleRows(
  ctx: Context,
  rows: readonly CordisBundlePatchRow[],
  options: CordisBundleMountOptions = {},
): Promise<CordisBundleMountResult> {
  const loader = getBundleLoader(ctx);
  if (!loader) {
    throw new Error('cordis loader service not available for bundle rows');
  }
  const result: CordisBundleMountResult = { created: [], failed: [] };
  for (const row of rows) {
    // info 布尔禁用行已在组装期剔除；表达式禁用行原样透传（Loader 求值）
    try {
      await runInPluginScope(row.id, async () => {
        await loader.create(toLoaderEntry(row));
        await loader.await();
      });
      result.created.push(row.id);
      // info 行注册表：client 面发现（plugins:getClientEntries 的 bundle 行并入）与
      //      源码端点放行共用；组行连同子行一并登记，卸载时成对移除
      registerMountedRowTree(row);
      invalidateBundleRowCaches();
    } catch (error) {
      // info 崩溃隔离：单行失败不阻断其余行（缺包/配置非法是常态，属数据演进）
      const reason = error instanceof Error ? error.message : String(error);
      result.failed.push({ id: row.id, reason });
      aiLogger.warn(`[cordis] bundle row "${row.id}" (${row.name}) failed to mount: ${reason}`);
    }
  }
  await loader.await().catch(() => undefined);
  // info 行级激活态留痕：PENDING（等 inject 服务）与 FAILED 必须可见，
  //      否则「行挂载成功但服务没提供」只能靠下游插件报错反推
  const pendingRows: string[] = [];
  for (const id of result.created) {
    try {
      const entry = loader.resolve?.(id) as { fiber?: { state?: unknown; _error?: unknown } } | undefined;
      const state = entry?.fiber?.state;
      if (typeof state === 'number' && state === FIBER_ACTIVE) {
        continue;
      }
      const error = entry?.fiber?._error;
      const reason = error instanceof Error ? error.message : error !== undefined ? String(error) : '';
      pendingRows.push(`${id}(state=${String(state)}${reason ? `: ${reason}` : ''})`);
    } catch {
      // info 条目读取失败不影响挂载结果统计
    }
  }
  if (!options.quietPending && pendingRows.length > 0) {
    aiLogger.warn(`[cordis] bundle rows 未激活 ${pendingRows.length}/${result.created.length}: ${pendingRows.join(', ')}`);
  }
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
      const descendantIds = listMountedDescendantIds(id);
      await loader.remove(id);
      await loader.await();
      mountedRows.delete(id);
      for (const descendantId of descendantIds) {
        mountedRows.delete(descendantId);
      }
      invalidateBundleRowCaches();
      removed += 1;
    } catch (error) {
      // info 崩溃隔离：单行卸载失败只记录（行可能已被宿主主链回收）
      aiLogger.warn(`[cordis] bundle row "${id}" failed to unmount: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return removed;
}
