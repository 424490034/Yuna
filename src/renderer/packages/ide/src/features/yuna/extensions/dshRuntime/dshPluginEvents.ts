/**
 * dshPluginEvents — 宿主侧 pluginEvents 流等价实现（渲染层）。
 *
 * 官方语义（dsh-client-hmr 的 Host Remote 服务）：插件 client 经
 * `ctx.remote.$mount(stub)` 注册 pluginEvents 命名空间后 follow 一个
 * baseline-and-increment 流——baseline 为完整 WebBootGraph，增量为
 * `{type:'graph'}`（图变化）与 `{type:'rebuilt'}`（单包重建）帧。
 *
 * 宿主口径：
 *   - 模块图在页内求值（无可拉取 combo url），图行仅携带 id/序位，url/rev 为占位
 *   - 无载体代际，rebuilt 帧不产生；增量仅 graph 帧（后续 load/求值触发）
 *   - follow 生成器按官方 follow(signal) 语义：signal 中止即结束
 */
import {
  listDshPluginModuleIds,
  listPendingDshModuleIds,
  onDshModuleGraphChanged,
} from './dshModuleRegistry';

/** 宿主侧 WebBootEntry 等价行（官方 url/rev 为可拉取 combo 引用；宿主页内求值仅保位序） */
export interface DshWebBootEntry {
  /** 行 id（模块名） */
  id: string;
  /** 官方为 combo url；宿主页内求值无此概念，占位空串 */
  url: string;
  /** 官方为 HMR 版本；宿主占位 '0' */
  rev: string;
  /** 依赖行 id（宿主图内 require 解析， wire 兼容占空） */
  inject: string[];
  /** 非基线模块说明符（宿主占空） */
  external: string[];
}

/** 宿主侧 WebBootGraph 等价图 */
export interface DshWebBootGraph {
  /** 图版本（每次结构变化递增） */
  rev: string;
  /** 行列表（注册序） */
  entries: DshWebBootEntry[];
  /** 官方为初始 combo 描述；宿主页内求值无此概念，恒空 */
  batches: Array<never>;
}

/** pluginEvents 流帧（官方 PluginsEventFrame 等价） */
export type DshPluginEventFrame =
  | { type: 'baseline'; graph: DshWebBootGraph }
  | { type: 'graph'; graph: DshWebBootGraph }
  | { type: 'rebuilt'; id: string; rev: string };

/** 图版本计数（每次 build 递增；rev 变化是消费方 sync 的去重锚） */
let graphRevision = 0;

/**
 * 构建当前模块图的宿主快照
 *
 * @returns WebBootGraph 等价图（行序 = 注册/求值序）
 */
export function buildDshModuleGraph(): DshWebBootGraph {
  graphRevision += 1;
  // info 行集 = 已求值 + 待求值（官方图行代表「factory 已到达的 bundle 行」，注册即入图）
  const ids = [...listDshPluginModuleIds(), ...listPendingDshModuleIds()];
  return {
    rev: `dsh-shim-${graphRevision}`,
    entries: ids.map((id) => ({
      id,
      url: '',
      rev: '0',
      inject: [],
      external: [],
    })),
    batches: [],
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
