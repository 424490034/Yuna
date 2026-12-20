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
import { GuiSnapshotStore, GuiToolError, resolveGuiSnapshotTtlMs } from './guiToolCore';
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

/** 系统键鼠偏好最小面（官方 cuaInputPreference 的消费子集） */
interface GuiCuaInputPreference {
  /** 是否禁止显式系统键鼠（取反即允许） */
  blocked: { get: () => boolean };
  /** 订阅偏好变化（返回退订函数） */
  onChange: (listener: () => void) => () => void;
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
  /** 已确认存在的工具注册函数（绑定所属对象，供偏好切换时重建工具复用） */
  const registerTool = toolsFacet.register.bind(toolsFacet);
  /** 读取当前作用域 computerUse 注册表（按次解析，避免服务重载后持有旧实例） */
  const readComputerUse = (): { providerName?: unknown } | undefined =>
    (ctx as { computerUse?: { providerName?: unknown } }).computerUse;
  // info fail-closed：computerUse 注册表缺失即抛错；provider 登记允许滞后
  //      （cua-windows 激活需先异步准备 native helper 才调用 register 登记 providerName，
  //      gui-tools 若在 apply 期校验 providerName 会因启动竞态永久进入 FAILED，改到工具执行时校验）
  if (!readComputerUse()) {
    throw new Error('GUI 工具装配失败：当前作用域未解析到 computerUse 注册表（cua provider 入口不可用）');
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
    // info 执行时校验 provider 就绪：滞后登记的 provider 完成后无需重挂 preset 即可正常调用
    if (readComputerUse()?.providerName === undefined) {
      throw new GuiToolError('CUA_UNAVAILABLE', 'GUI 工具暂不可用：cua provider 尚未就绪（请确认已启用自动电脑操作并等待初始化完成）');
    }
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
  /** 读取官方 cuaInputPreference 偏好对象（缺失返回 undefined） */
  const readPreference = (): GuiCuaInputPreference | undefined => {
    const getService = (ctx as { get?: (name: string) => unknown }).get;
    if (typeof getService !== 'function') {
      return undefined;
    }
    const value = getService.call(ctx, 'cuaInputPreference');
    if (!value || typeof value !== 'object') {
      return undefined;
    }
    const candidate = value as Partial<GuiCuaInputPreference>;
    return candidate.blocked && typeof candidate.blocked.get === 'function'
      && typeof candidate.onChange === 'function'
      ? (candidate as GuiCuaInputPreference)
      : undefined;
  };
  /** 系统键鼠偏好对象（缺省无偏好时按允许处理） */
  const preference = readPreference();
  /** 当前是否允许模型请求系统键鼠（阻断态取反） */
  let systemInputAllowed = preference ? !preference.blocked.get() : true;
  /** 按当前系统键鼠开关重建并注册 13 个工具（切换后即时更换模型可见 schema） */
  const registerTools = (): void => {
    for (const dispose of disposers.splice(0).reverse()) {
      dispose();
    }
    const definitions = createGuiToolDefinitions({
      store,
      callCua,
      cropImage: host.cropImage,
      systemInput: systemInputAllowed,
    });
    for (const name of GUI_TOOL_NAMES) {
      disposers.push(registerTool(definitions[name]));
    }
  };
  registerTools();
  /** 偏好变化监听注销器 */
  const offPreference = preference
    ? preference.onChange(() => {
        const next = !preference.blocked.get();
        if (next === systemInputAllowed) {
          return;
        }
        systemInputAllowed = next;
        registerTools();
      })
    : () => undefined;
  return () => {
    offPreference();
    for (const dispose of disposers.splice(0).reverse()) {
      dispose();
    }
  };
}

/** 导出工具名集合与类型供装配面引用 */
export { GUI_TOOL_NAMES };
export type { GuiToolName };
