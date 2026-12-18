/**
 * guiPlugin — GUI 结构化工具插件装配层（方案 B）。
 *
 * 职责：
 *   1. 校验宿主 tools 服务与 cua provider 可用（缺失即抛错，fail-closed）
 *   2. 把 13 个结构化 GUI 工具注册到 ctx.tools（preset scope 层）
 *   3. 工具执行经嵌套 tools.execute 派发 raw `cua`（只带 calls+agent+signal，
 *      缺省 toolStep 避开声明校验、缺省 log 避免重复根日志事件）
 *   4. 转发嵌套批次 additionalContexts/concluded 到 exec.deferContext/concludeTurn
 *
 * 探测说明：raw `cua` 由 provider 按 agent scope 注册（preset scope 的子代层），
 * preset scope 视角不可见；故以 `ctx.computerUse` 注册表（provider 行激活即登记）
 * 作为「原生 cua 面可用」的探测锚点。
 *
 * 约束：仅 ctx.tools.register（preset 子插件禁止发布根域服务）。
 */
import { GuiSnapshotStore, resolveGuiSnapshotTtlMs } from './guiToolCore';
import { createGuiToolDefinitions, GUI_TOOL_NAMES, type GuiToolName } from './guiToolDefs';

/** 官方 ToolsService 最小面（探测与嵌套批派发） */
interface ToolsServiceMin {
  /** 解析工具定义（raw cua 探测用；scope 缺省读未隔离视图） */
  get: (name: string, scope?: unknown) => unknown;
  /** 批派发入口 */
  execute: (input: {
    calls: Array<{ id: string; type: 'tool-call'; name: string; arguments: string }>;
    signal: AbortSignal;
    agent?: unknown;
  }) => Promise<{
    results: Array<{
      callId: string;
      result:
        | { isError: false; value: unknown }
        | { isError: true; error?: { code?: string; message?: string } };
    }>;
    additionalContexts?: readonly unknown[];
    concluded?: boolean;
  }>;
}

/** 插件宿主依赖 */
export interface GuiToolsHost {
  /** 官方 tools 服务 */
  toolsService: ToolsServiceMin;
  /** 截图裁剪实现（宿主注入 sharp 封装；缺省 gui_zoom 报 CROP_UNAVAILABLE） */
  cropImage?: (input: {
    data: Buffer;
    region: { x: number; y: number; width: number; height: number };
  }) => Promise<{ data: Buffer; width: number; height: number }>;
  /** 快照 TTL 覆盖（缺省读配置/环境/默认 300s） */
  ttlMs?: number;
}

/** 判定值是否为普通记录 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 嵌套调用 id（批次内唯一即可） */
function nextCallId(): string {
  return `gui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 装配 GUI 结构化工具（preset 子插件 init 调用）
 *
 * @param ctx preset scope 上下文（提供 ctx.tools.register 与 scopeOf）
 * @param host 宿主依赖
 * @returns 卸载函数（注销全部工具）
 */
export function installGuiTools(ctx: unknown, host: GuiToolsHost): () => void {
  // info fail-closed：tools 服务缺失直接抛错，不注册任何工具
  const service = host?.toolsService;
  if (!isRecord(service) || typeof service.get !== 'function' || typeof service.execute !== 'function') {
    throw new Error('GUI 工具装配失败：宿主未提供官方 tools 服务');
  }
  const toolsFacet = (ctx as { tools?: { register?: (def: unknown) => () => void } }).tools;
  if (typeof toolsFacet?.register !== 'function') {
    throw new Error('GUI 工具装配失败：上下文缺少 tools.register');
  }
  // info fail-closed：computerUse 注册表缺失或未登记 provider 即抛错
  // （raw cua 在 agent 子代 scope 层，preset 视角不可见；computerUse 由 provider 行激活登记）
  const computerUse = (ctx as { computerUse?: { providerName?: unknown } }).computerUse;
  if (!computerUse || computerUse.providerName === undefined) {
    throw new Error('GUI 工具装配失败：当前作用域未解析到 cua provider（computerUse 注册表为空）');
  }
  /** 会话级快照存储（WeakMap 按会话对象隔离） */
  const store = new GuiSnapshotStore(resolveGuiSnapshotTtlMs(host.ttlMs));
  /** 已注册工具的注销器 */
  const disposers: Array<() => void> = [];
  /**
   * 经嵌套 tools.execute 派发原生 cua 调用
   *
   * @param request method+params
   * @param context 会话对象/取消信号/批次补充转发
   * @returns 原生返回值
   */
  const callCua = async (
    request: { method: string; params: Record<string, unknown> },
    context: {
      agent?: unknown;
      signal?: AbortSignal;
      forward?: (nested: { additionalContexts?: readonly unknown[]; concluded?: boolean }) => void;
    },
  ): Promise<unknown> => {
    const reply = await service.execute({
      calls: [
        {
          id: nextCallId(),
          type: 'tool-call',
          name: 'cua',
          arguments: JSON.stringify(request),
        },
      ],
      signal: context?.signal ?? new AbortController().signal,
      // info 只带 calls+agent+signal：缺 toolStep（旁路声明校验）与 log（免重复根日志事件）
      agent: context?.agent,
    });
    const result = reply?.results?.[0];
    if (!result) {
      throw Object.assign(new Error('嵌套批次无结果'), { code: 'NATIVE_FAILED' });
    }
    // info 批次补充转发：additionalContexts/concluded 回传工具执行上下文
    context?.forward?.({
      additionalContexts: reply.additionalContexts,
      concluded: reply.concluded === true,
    });
    if (result.result.isError === true) {
      const failure = result.result.error;
      throw Object.assign(new Error(failure?.message ?? '原生 cua 调用失败'), {
        code: failure?.code ?? 'NATIVE_FAILED',
      });
    }
    return result.result.value;
  };
  /** 工具定义工厂（绑定 callCua 与裁剪依赖） */
  const definitions = createGuiToolDefinitions({
    store,
    callCua,
    cropImage: host.cropImage,
  });
  /** 逐工具注册（scoped layer；官方 disposer 语义） */
  for (const name of GUI_TOOL_NAMES) {
    disposers.push(toolsFacet.register(definitions[name]));
  }
  return () => {
    for (const dispose of disposers.splice(0).reverse()) {
      dispose();
    }
  };
}

/** 导出工具名集合与类型供装配面引用 */
export { GUI_TOOL_NAMES };
export type { GuiToolName };
