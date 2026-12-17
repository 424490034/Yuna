/**
 * dshPluginEvents — 宿主侧 pluginEvents 流等价实现（渲染层）。
 *
 * 官方语义（dsh-client-hmr 的 Host Remote 服务）：插件 client 经
 * `ctx.remote.$mount(stub)` 注册 pluginEvents 命名空间后 follow 一个
 * baseline-and-increment 流——baseline 为完整 WebBootGraph，增量为
 * `{type:'graph'}`（图变化）与 `{type:'rebuilt'}`（单包重建）帧。
 *
 * 宿主口径：
 *   - 模块图在页内求值（无可拉取 combo url），图行仍携带真实声明字段
 *     （inject/external/immediately/isolation），url/rev 取入口地址与文件修订号
 *   - 批次按 bootstrap（immediately 一阶段）与 application（常规序）两阶段划分，
 *     url 为 combo 组合地址（基址 + installDir/path/rev 查询），供渲染层两阶段预取
 *   - 无载体代际，rebuilt 帧不产生；增量仅 graph 帧（后续 load/求值触发）
 *   - follow 生成器按官方 follow(signal) 语义：signal 中止即结束
 */
import {
  listDshPluginModuleIds,
  listPendingDshModuleIds,
  readDshModuleOwnerMeta,
  onDshModuleGraphChanged,
} from './dshModuleRegistry';

/** 宿主侧 WebBootEntry 等价行（官方 url/rev 为可拉取 combo 引用；宿主页内求值仅保位序） */
export interface DshWebBootEntry {
  /** 行 id（模块名） */
  id: string;
  /** 入口源码地址（官方为 relative 单资源 combo 引用） */
  url: string;
  /** 入口文件修订号（官方为 HMR 版本） */
  rev: string;
  /** 依赖行 id（dsh.client.inject 声明边） */
  inject: string[];
  /** 非基线模块说明符（dsh.client.external 声明） */
  external: string[];
  /** 官方 immediately 一阶段预取标记（缺省不输出） */
  immediately?: boolean;
  /** 隔离域模式（缺省不输出） */
  isolation?: 'script' | 'style' | 'scriptandstyle';
}

/** 初始批次阶段（官方 WebBootBatchPhase） */
export type DshWebBootBatchPhase = 'bootstrap' | 'application';

/** 初始 combo 批次（官方 WebBootBatch 等价） */
export interface DshWebBootBatch {
  /** 阶段：parser 阻塞引导批次或预加载应用批次 */
  phase: DshWebBootBatchPhase;
  /** combo 组合地址 */
  url: string;
  /** 批次内容修订号（各入口修订号按序哈希） */
  rev: string;
  /** 批次包含的图行 id（按执行序） */
  entries: string[];
}

/** 宿主侧 WebBootGraph 等价图 */
export interface DshWebBootGraph {
  /** 图版本（每次结构变化递增） */
  rev: string;
  /** 行列表（注册序，脚本隔离行仍保留 url/rev） */
  entries: DshWebBootEntry[];
  /** 初始批次（bootstrap 一阶段 + application 二阶段） */
  batches: DshWebBootBatch[];
}

/** pluginEvents 流帧（官方 PluginsEventFrame 等价） */
export type DshPluginEventFrame =
  | { type: 'baseline'; graph: DshWebBootGraph }
  | { type: 'graph'; graph: DshWebBootGraph }
  | { type: 'rebuilt'; id: string; rev: string };

/** 图版本计数（每次 build 递增；rev 变化是消费方 sync 的去重锚） */
let graphRevision = 0;

/**
 * 计算批次修订号（12 位 hex，官方 comboRevision 等价的 FNV-1a 摘要）
 *
 * @param entries 批次行清单（id + rev）
 * @returns 12 位十六进制修订号
 */
function batchRevOf(entries: Array<{ id: string; rev: string }>): string {
  const input = entries.map((item) => `${item.id}:${item.rev}`).join('\n');
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').slice(0, 8).padEnd(12, '0');
}

/**
 * 构造单个批次的 combo 组合地址
 *
 * @param baseUrl nodeServer API 基址（缺失时返回空串）
 * @param entries 批次的图行原始信息（入口地址、安装目录）
 * @returns combo 地址；无法构造时为空串
 */
function buildBatchUrl(
  baseUrl: string | undefined,
  entries: Array<{ pluginId?: string; entryUrl?: string; installDir?: string; id: string }>,
): string {
  if (!baseUrl || entries.length === 0) {
    return '';
  }
  const items: Array<{ key: string; installDir: string; path: string; rev?: string }> = [];
  for (const entry of entries) {
    const installDir = entry.installDir;
    if (!installDir || !entry.entryUrl) {
      return '';
    }
    try {
      const url = new URL(entry.entryUrl);
      const entryPath = url.searchParams.get('path') ?? '';
      const rev = url.searchParams.get('rev') ?? undefined;
      if (!entryPath) {
        return '';
      }
      items.push({
        key: entry.pluginId ?? entry.id,
        installDir,
        path: entryPath,
        ...(rev ? { rev } : {}),
      });
    } catch {
      return '';
    }
  }
  let json: string;
  try {
    json = JSON.stringify(items);
  } catch {
    return '';
  }
  return `${baseUrl.replace(/\/+$/, '')}/ide/plugin/combo?items=${encodeBase64Url(json)}`;
}

/**
 * UTF-8 文本编码为 base64url（渲染层无 Buffer）
 *
 * @param text 原始文本
 * @returns base64url 字符串
 */
function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 图行构造输入 */
interface GraphRowSource {
  /** 模块 id */
  id: string;
  /** 归属元信息（可能缺省） */
  meta: ReturnType<typeof readDshModuleOwnerMeta>;
}

/**
 * 把模块 id 解析为图行（官方 graphRow 等价）
 *
 * @param source 模块 id 与归属元信息
 * @returns 图行
 */
function buildGraphRow(source: GraphRowSource): DshWebBootEntry {
  const { id, meta } = source;
  const entryUrl = meta?.entryUrl ?? '';
  let rev = '0';
  if (entryUrl) {
    try {
      rev = new URL(entryUrl).searchParams.get('rev') ?? '0';
    } catch {
      rev = '0';
    }
  }
  return {
    id,
    url: entryUrl,
    rev,
    inject: [...(meta?.inject ?? [])],
    external: [...(meta?.external ?? [])],
    ...(meta?.immediately ? { immediately: true } : {}),
    ...(meta?.isolation ? { isolation: meta.isolation } : {}),
  };
}

/**
 * 构建初始阶段批次（bootstrap 一阶段 + application 二阶段）
 *
 * 口径与官方 compose 一致：script 隔离行不进入批次（由自身 url 加载）；
 * bootstrap 阶段仅含 immediately 行，application 阶段为剩余行（保持图行序）。
 * 无可用基址或入口信息时返回空批次以保持兼容（图行仍完整）。
 *
 * @param rows 图行清单（含元信息）
 * @returns 批次清单
 */
function buildBootBatches(
  rows: Array<{ entry: DshWebBootEntry; meta: ReturnType<typeof readDshModuleOwnerMeta> }>,
): DshWebBootBatch[] {
  const batches: DshWebBootBatch[] = [];
  const eligible = rows.filter((row) => {
    const isolation = row.entry.isolation;
    return isolation !== 'script' && isolation !== 'scriptandstyle';
  });
  if (eligible.length === 0) {
    return batches;
  }
  // info 批次基址取首个可解析元信息的基址；缺失则跳过批次（保持旧占位口径）
  const baseUrl = eligible.find((row) => row.meta?.baseUrl)?.meta?.baseUrl;
  const bootstrap = eligible.filter((row) => row.entry.immediately === true);
  const application = eligible.filter((row) => row.entry.immediately !== true);
  const pushBatch = (phase: DshWebBootBatchPhase, group: typeof eligible): void => {
    if (group.length === 0) {
      return;
    }
    const url = buildBatchUrl(
      baseUrl,
      group.map((row) => ({
        id: row.entry.id,
        ...(row.meta?.pluginId ? { pluginId: row.meta.pluginId } : {}),
        ...(row.meta?.entryUrl ? { entryUrl: row.meta.entryUrl } : {}),
        ...(row.meta?.installDir ? { installDir: row.meta.installDir } : {}),
      })),
    );
    if (!url) {
      return;
    }
    batches.push({
      phase,
      url,
      rev: batchRevOf(group.map((row) => ({ id: row.entry.id, rev: row.entry.rev }))),
      entries: group.map((row) => row.entry.id),
    });
  };
  pushBatch('bootstrap', bootstrap);
  pushBatch('application', application);
  return batches;
}

/**
 * 构建当前模块图的宿主快照
 *
 * @returns WebBootGraph 等价图（行序 = 注册/求值序）
 */
export function buildDshModuleGraph(): DshWebBootGraph {
  graphRevision += 1;
  // info 行集 = 已求值 + 待求值（官方图行代表「factory 已到达的 bundle 行」，注册即入图）
  const ids = [...listDshPluginModuleIds(), ...listPendingDshModuleIds()];
  const rows = ids.map((id) => ({ entry: buildGraphRow({ id, meta: readDshModuleOwnerMeta(id) }), meta: readDshModuleOwnerMeta(id) }));
  return {
    rev: `dsh-shim-${graphRevision}`,
    entries: rows.map((row) => row.entry),
    batches: buildBootBatches(rows),
  };
}

/**
 * 宿主侧 pluginEvents/follow：baseline + graph 增量流
 *
 * @param signal 流取消信号（官方 follow 的 generation cancellation）
 * @returns 帧流（signal 中止即结束）
 */
export async function* followDshPluginEvents(
  signal: AbortSignal,
): AsyncGenerator<DshPluginEventFrame> {
  // info 官方 follow(signal) 首步 throwIfAborted；jsdom 信号面缺该方法，等价手写
  if (signal.aborted) {
    throw new Error('pluginEvents follow aborted before start');
  }
  /** 待发帧队列（图变化事件同步触发，生成器拉取节奏异步） */
  const pending: DshPluginEventFrame[] = [];
  let wake: (() => void) | undefined;
  let closed = false;
  const offGraph = onDshModuleGraphChanged(() => {
    pending.push({ type: 'graph', graph: buildDshModuleGraph() });
    if (wake) {
      wake();
    }
  });
  const abort = (): void => {
    closed = true;
    if (wake) {
      wake();
    }
  };
  signal.addEventListener('abort', abort, { once: true });
  try {
    yield { type: 'baseline', graph: buildDshModuleGraph() };
    while (!closed && !signal.aborted) {
      const frame = pending.shift();
      if (frame) {
        yield frame;
      } else {
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
    }
  } finally {
    offGraph();
    signal.removeEventListener('abort', abort);
  }
}
