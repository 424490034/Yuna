/**
 * cordisProfileBridge — 官方配置体系的宿主等价桥（profileContext + configEditor）。
 *
 * 背景：官方 `@deepseek-ai/dsh-settings` 声明 `inject = ['configEditor', 'profileContext']`，
 * 其 describe/write 全部经 configEditor 读写 loader 树条目配置。此前宿主未挂这两个服务，
 * settings 面半死（插件卡片保存/ns 匹配断裂）。本桥提供等价实现：
 *   - profileContext：目录事实（home/dir/patchPath），只读。
 *   - configEditor：entries/configuration/edit 三面，edit 校验后经 Loader Entry.update
 *     走官方 volatile-only/重挂语义，并回落 pluginConfigStore 持久化（跨重启一致）。
 *
 * 等价范围声明：官方 ConfigEditor 深绑 profile patch 文件体系（YAML 层叠/文件锁/插行），
 * 本桥不做文件层叠——override 即条目当前 raw config，inherited 恒为空对象。
 */
import path from 'node:path';
import { app } from 'electron';

import { aiLogger } from '../../../../../logger';
import { findInstallDirByPluginId } from '../cordisActivationRegistry';
import { persistHostRowConfig } from '../hostRowConfigStore';
import { persistPluginConfig } from '../pluginConfigStore';
import { unwrapVolatileConfig } from './cordisConfigAdapter';

/** loader 条目的最小形状（结构类型，避免耦合包类型面） */
interface LoaderEntryLike {
  /** 条目选项（id/name/config） */
  options: { id?: string; name?: string; config?: unknown };
  /** 条目 fiber（激活后存在） */
  fiber?: {
    /** 状态码（2 = ACTIVE） */
    state?: number;
    /** 配置校验（Schemastery） */
    resolveConfig: (config: unknown) => unknown;
  };
  /** 官方更新入口（volatile-only 就地提交 / 普通变更重挂） */
  update: (options: { config?: unknown }) => Promise<void>;
}

/** 由宿主运行态投影写入、无需落盘的组合行（每次启动按 IDE 设置重建） */
const HOST_PROJECTED_ROW_IDS = new Set(['llm-pi-ai', 'agent-default-model']);

/** configEditor.configuration() 的行形状（与官方一致） */
export interface CordisConfigurationRow {
  /** loader 条目 */
  entry: LoaderEntryLike;
  /** 继承层（本桥恒为空对象） */
  inherited: Record<string, unknown>;
  /** 覆盖层（本桥即条目当前 raw config） */
  override: Record<string, unknown>;
  /** 是否插行（本桥恒 true） */
  inserted: boolean;
}

/** profileContext 官方形状的最小子集 */
interface CordisProfileContext {
  /** profile 名 */
  name: string;
  /** profile 目录 */
  dir: string;
  /** 配置补丁文件路径 */
  patchPath: string;
  /** 解析锚点（应用根） */
  installAnchor: string;
  /** 进程工作目录 */
  cwd: string;
  /** 数据主目录 */
  home: string;
  /** 启动捆绑包 */
  startedBundles: readonly string[];
  /** 命令行覆盖文件 */
  overlayPaths: readonly string[];
}

/** 读取应用锚点（非 Electron 环境回落进程工作目录） */
function resolveAppAnchor(): string {
  try {
    return app?.getAppPath?.() ?? process.cwd();
  } catch {
    return process.cwd();
  }
}

/** 读取数据主目录（非 Electron 环境回落进程工作目录；credentials 落盘路径复用） */
export function resolveDataHome(): string {
  try {
    return app?.getPath?.('userData') ?? process.cwd();
  } catch {
    return process.cwd();
  }
}

/**
 * 由根 Context 读取 loader 服务并列出活动条目（同 id 去重取首个）
 *
 * @param ctx 根 Context
 * @returns 活动条目数组
 */
function listLoaderEntries(ctx: unknown): LoaderEntryLike[] {
  const loader = (ctx as { loader?: { entries?: () => Iterable<LoaderEntryLike> } }).loader;
  if (!loader || typeof loader.entries !== 'function') {
    return [];
  }
  const seen = new Set<string>();
  const result: LoaderEntryLike[] = [];
  for (const entry of loader.entries()) {
    const id = typeof entry.options?.id === 'string' ? entry.options.id : '';
    if (id === '' || seen.has(id)) {
      continue;
    }
    seen.add(id);
    result.push(entry);
  }
  return result;
}

/**
 * 由 loader 条目反查安装目录（经激活注册表 pluginId 匹配）
 *
 * @param entry loader 条目
 * @returns 安装目录；未激活或无记录时 undefined
 */
function resolveInstallDirOf(entry: LoaderEntryLike): string | undefined {
  const id = entry.options?.id;
  if (typeof id !== 'string' || id === '') {
    return undefined;
  }
  return findInstallDirByPluginId(id);
}

/**
 * 挂载 profileContext 与 configEditor（幂等；重复挂载仅刷新目录事实）
 *
 * @param ctx cordis 根 Context
 */
export function mountCordisProfileBridge(ctx: unknown): void {
  if (!ctx || typeof ctx !== 'object') {
    return;
  }
  const dataHome = resolveDataHome();
  const appAnchor = resolveAppAnchor();
  const patchPath = path.join(dataHome, 'cordis.yml');
  const profileContext: CordisProfileContext = {
    name: 'yuna',
    dir: dataHome,
    patchPath,
    installAnchor: appAnchor,
    cwd: process.cwd(),
    home: dataHome,
    startedBundles: [],
    overlayPaths: [],
  };
  const configEditor = {
    /** 配置补丁文件路径（官方接口面） */
    get documentPath(): string {
      return patchPath;
    },
    /** 地址able 条目清单（同 id 去重） */
    entries(): LoaderEntryLike[] {
      return listLoaderEntries(ctx);
    },
    /** 条目继承/覆盖层读数（本桥：override 即当前 raw config） */
    configuration(): CordisConfigurationRow[] {
      return listLoaderEntries(ctx).map((entry) => ({
        entry,
        inherited: {},
        // info 条目 config 可能已带 volatile 活引用（函数属性），structuredClone 会抛
        //      DataCloneError；先展开成普通值再克隆
        override: structuredClone(
          unwrapVolatileConfig(entry.options?.config ?? {}) as Record<string, unknown>,
        ),
        inserted: true,
      }));
    },
    /** 校验 → loader 官方更新（volatile-only/重挂）→ pluginConfigStore 持久化 */
    async edit(
      entry: LoaderEntryLike,
      change: (current: Record<string, unknown>, inherited: Record<string, unknown>) => Record<string, unknown>,
    ): Promise<void> {
      if (entry.fiber === undefined) {
        throw new Error('Configuration entry is no longer available');
      }
      // info 同 configuration()：活引用不可 structuredClone，先展开；写回后由 schema 重新包装
      const current = structuredClone(
        unwrapVolatileConfig(entry.options?.config ?? {}) as Record<string, unknown>,
      );
      const next = change(current, {});
      // info 与官方一致：写前先过插件 schema 校验，拒绝时保持原配置不动
      entry.fiber.resolveConfig(next);
      const installDir = resolveInstallDirOf(entry);
      if (installDir) {
        // info 官方组合行：同步改写插件 patch 层，再由 Loader 更新主入口行
        const { updateComposedPluginConfig } = await import('../cordisPluginComposition');
        const composedUpdated = await updateComposedPluginConfig(installDir, next);
        if (!composedUpdated) {
          await entry.update({ config: next });
        }
        // info 落盘只存普通值：活引用序列化后是 `{}`，会让下次激活丢掉全部配置
        persistPluginConfig(installDir, unwrapVolatileConfig(next) as Record<string, unknown>);
      } else {
        await entry.update({ config: next });
        // info 宿主组合行（如 ui-cua）无插件安装目录：按 Loader 条目 id 落盘宿主行配置；
        //      运行态投影行（llm-pi-ai/agent-default-model）由 IDE 设置在下次启动重建，无需落盘
        const rowId = typeof entry.options?.id === 'string' ? entry.options.id : '';
        const persisted = rowId ? persistHostRowConfig(rowId, next) : false;
        if (!persisted && !HOST_PROJECTED_ROW_IDS.has(rowId)) {
          aiLogger.warn(`[cordis] configEditor edit skipped persistence: entry "${String(entry.options?.id)}" has no activation record`);
        }
      }
    },
  };
  const reflect = (ctx as { provide?: (name: string, value: unknown) => unknown }).provide;
  if (typeof reflect !== 'function') {
    aiLogger.warn('[cordis] profile bridge skipped: context does not expose provide()');
    return;
  }
  reflect.call(ctx, 'profileContext', profileContext);
  reflect.call(ctx, 'configEditor', configEditor);
  aiLogger.info('[cordis] profile bridge mounted (profileContext/configEditor)');
}
