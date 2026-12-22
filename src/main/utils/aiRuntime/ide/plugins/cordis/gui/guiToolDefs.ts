/**
 * guiToolDefs — 13 个结构化 GUI 工具定义工厂（方案 B 工具面）。
 *
 * 职责：
 *   1. 把轻量参数（元素 token / zoom 坐标 / 应用选择器）翻译为原生 cua 调用
 *   2. 经宿主注入的 callCua（嵌套 tools.execute 派发）调原生 raw `cua`
 *   3. 维护 GuiSnapshotStore 的元素 token 与 zoom 记录，统一 TTL 与 stale 语义
 *
 * 约束：全部原生交互走注入的 callCua / cropImage，不直接 import cordis/dsh
 * 运行时，便于单测替身覆盖；错误统一归一为 GuiToolError（稳定错误码）。
 */
import {
  clampCropRegion,
  GuiToolError,
  mapZoomPointToScreenshot,
  type GuiBounds,
  type GuiSnapshotStore,
} from './guiToolCore';

/** 结构化 GUI 工具名（与装配面/builtinAgents 提示词一致） */
export const GUI_TOOL_NAMES = [
  'gui_observe',
  'gui_zoom',
  'gui_click',
  'gui_right_click',
  'gui_double_click',
  'gui_drag',
  'gui_scroll',
  'gui_key',
  'gui_type',
  'gui_set_value',
  'gui_list_windows',
  'gui_desktop',
  'gui_launch',
] as const;

/** 结构化 GUI 工具名类型 */
export type GuiToolName = (typeof GUI_TOOL_NAMES)[number];

/** 原生 cua 最小调用面（宿主经嵌套 tools.execute 派发；context 携带会话与转发） */
export type GuiCallCua = (
  request: { method: string; params: Record<string, unknown> },
  context: {
    /** 会话对象（嵌套批次 scope 解析 raw cua） */
    agent?: unknown;
    /** 取消信号 */
    signal?: AbortSignal;
    /** 嵌套批次补充转发（additionalContexts/concluded） */
    forward?: (nested: { additionalContexts?: readonly unknown[]; concluded?: boolean }) => void;
  },
) => Promise<unknown>;

/** 截图裁剪最小面（宿主注入 sharp 实现；测试注入替身） */
export type GuiCropImage = (input: {
  data: Buffer;
  region: GuiBounds;
  format?: 'png' | 'jpeg';
}) => Promise<{ data: Buffer; width: number; height: number }>;

/** 嵌套执行补充转发面（callCua 实现经 forward 回调转发批次补充） */
export interface GuiToolNested {
  /** 嵌套批次附加上下文消息（转发给 exec.deferContext） */
  additionalContexts?: readonly unknown[];
  /** 嵌套批次结束轮次标记（转发给 exec.concludeTurn） */
  concluded?: boolean;
}

/** GUI 工具定义（宿主装配面最小形状；字段命名与本仓插件装配约定一致） */
export interface GuiToolDefinition {
  /** 工具名 */
  name: string;
  /** 描述（模型可见） */
  description: string;
  /** 参数 JSON Schema */
  parameters: Record<string, unknown>;
  /** 输出声明（schema 恒空对象；render 产出文本/图片块） */
  output: {
    schema: Record<string, unknown>;
    render: (args: unknown, value: unknown) => Array<Record<string, unknown>>;
  };
  /** 执行体 */
  execute: (args: unknown, exec: GuiToolExec) => Promise<unknown>;
}

/** 工具执行上下文最小面（本仓装配层传递会话/信号/转发回调的字段集） */
export interface GuiToolExec {
  /** 所属会话对象（快照存储键） */
  agent?: unknown;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 延迟上下文转发 */
  deferContext?: (context: unknown) => void;
  /** 结束轮次标记转发 */
  concludeTurn?: () => void;
}

/** 工厂依赖（宿主装配面注入） */
export interface GuiToolDeps {
  /** 会话级快照存储 */
  store: GuiSnapshotStore;
  /** 原生 cua 调用面（宿主嵌套 execute 派发） */
  callCua: GuiCallCua;
  /** 截图裁剪实现（缺省抛 CROP_UNAVAILABLE） */
  cropImage?: GuiCropImage;
  /** 是否允许模型请求系统键鼠（缺省 true；false 时 schema 与说明不暴露 useSystemInput） */
  systemInput?: boolean;
}

/** 参数记录类型别名 */
type Args = Record<string, unknown>;

/** 落点描述（元素 token 或坐标） */
interface GuiPointRef {
  /** 元素 token */
  element?: string;
  /** 截图像素坐标（或 zoom 图内坐标，带 zoomId 时） */
  x?: number;
  y?: number;
  /** zoom 标识（提供时 x/y 为 zoom 输出图内坐标） */
  zoomId?: string;
  /** 坐标落点所属应用（无 zoomId 时必填） */
  appHandle?: string;
  /** 坐标落点所属窗口 */
  windowId?: string;
}

/** 判定值是否为普通记录 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 判定错误是否为取消类（取消按原语义抛出，不包 GUI 错误） */
function isAbortLike(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * 把捕获错误归一为 GuiToolError（保留原生消息文本）
 *
 * @param error 捕获错误
 * @returns GUI 工具错误
 */
function toGuiError(error: unknown): GuiToolError {
  if (error instanceof GuiToolError) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  const codeMatch = /^([A-Z][A-Z0-9_]{2,})\b/u.exec(message);
  return new GuiToolError(codeMatch ? codeMatch[1] : 'NATIVE_FAILED', message);
}

/** 校验必填参数（缺失抛 INVALID_ARGUMENT） */
function requireField(value: unknown, name: string): void {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    throw new GuiToolError('INVALID_ARGUMENT', `缺少必填参数 "${name}"`);
  }
}

/** 校验数字参数（非法抛 INVALID_ARGUMENT） */
function requireNumber(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new GuiToolError('INVALID_ARGUMENT', `参数 "${name}" 必须为数字`);
  }
  return value;
}

/** 透传到原生参数的键表（避免逐工具复制） */
const PASS_KEYS = [
  'mouseButton',
  'modifiers',
  'clickCount',
  'holdMs',
  'durationMs',
  'steps',
  'useSystemInput',
  'includeMenus',
  'details',
  'showDiff',
  'maxElements',
  'maxDepth',
  'format',
] as const;

/** 收集参数中的透传键（仅复制存在项） */
function pickPassThrough(args: Args): Args {
  const picked: Args = {};
  for (const key of PASS_KEYS) {
    if (args[key] !== undefined) {
      picked[key] = args[key];
    }
  }
  return picked;
}

/** 校验执行上下文携带会话对象（快照存储键） */
function requireAgent(exec: GuiToolExec | undefined): object {
  const agent = exec?.agent;
  if (!agent || typeof agent !== 'object') {
    throw new GuiToolError('NO_AGENT', '缺少会话上下文（agent）');
  }
  return agent;
}

/**
 * 解析落点为原生参数片段
 *
 * @param store 快照存储
 * @param agent 会话对象
 * @param point 落点描述
 * @returns 原生参数片段（元素引用或绝对像素坐标）
 */
function resolvePointTarget(
  store: GuiSnapshotStore,
  agent: object,
  point: GuiPointRef | undefined,
): Args {
  if (!isRecord(point)) {
    throw new GuiToolError('INVALID_ARGUMENT', '缺少落点参数（element 或 point）');
  }
  if (typeof point.element === 'string' && point.element !== '') {
    const { element, snapshot } = store.resolveElement(agent, point.element);
    return {
      appHandle: snapshot.appHandle,
      ...(snapshot.windowId ? { windowId: snapshot.windowId } : {}),
      snapshotId: snapshot.providerSnapshotId,
      elementId: element.providerElementId,
    };
  }
  if (typeof point.x === 'number' && typeof point.y === 'number') {
    if (typeof point.zoomId === 'string' && point.zoomId !== '') {
      const zoom = store.resolveZoom(agent, point.zoomId);
      const mapped = mapZoomPointToScreenshot(zoom, point.x, point.y);
      return {
        appHandle: zoom.appHandle,
        windowId: zoom.windowId,
        x: mapped.x,
        y: mapped.y,
      };
    }
    if (typeof point.appHandle !== 'string' || point.appHandle === '') {
      throw new GuiToolError('INVALID_ARGUMENT', '坐标落点缺少 appHandle（或提供 element/zoomId）');
    }
    return {
      appHandle: point.appHandle,
      ...(typeof point.windowId === 'string' && point.windowId !== '' ? { windowId: point.windowId } : {}),
      x: point.x,
      y: point.y,
    };
  }
  throw new GuiToolError('INVALID_ARGUMENT', '落点必须提供 element 或 point{x,y[,zoomId]}');
}

/**
 * 执行原生 cua 调用并转发嵌套批次上下文/结束信号
 *
 * @param deps 工厂依赖
 * @param exec 执行上下文
 * @param method 原生方法
 * @param params 原生参数
 * @returns 原生返回值
 */
async function runNested(
  call: GuiBoundCall,
  method: string,
  params: Args,
): Promise<unknown> {
  // info 上下文由 execute 入口统一织入（bound call），此处仅做错误归一
  let value: unknown;
  try {
    value = await call({ method, params });
  } catch (error) {
    if (isAbortLike(error)) {
      throw error;
    }
    throw toGuiError(error);
  }
  return value;
}

/** 已织入执行上下文的原生调用面（run* 助手统一入参） */
export type GuiBoundCall = (
  request: { method: string; params: Record<string, unknown> },
) => Promise<unknown>;

/** 截图返回值记录形状 */
interface ScreenshotValue {
  data: string;
  mimeType: string;
  pixelWidth: number;
  pixelHeight: number;
  windowId: string;
  bounds: GuiBounds;
  coordinateSpace: string;
}

/** 校验并归一原生截图返回值 */
function parseScreenshot(value: unknown): ScreenshotValue {
  if (
    !isRecord(value) ||
    typeof value.data !== 'string' ||
    typeof value.mimeType !== 'string' ||
    typeof value.pixelWidth !== 'number' ||
    typeof value.pixelHeight !== 'number' ||
    typeof value.windowId !== 'string' ||
    !isRecord(value.bounds)
  ) {
    throw new GuiToolError('NATIVE_FAILED', '截图返回值非法');
  }
  return value as unknown as ScreenshotValue;
}

/** 解析查询文本为小写关键词（空查询=全量） */
function splitQueryTermsSafe(query: unknown): string[] {
  if (typeof query !== 'string' || query.trim() === '') {
    return [];
  }
  return query
    .toLowerCase()
    .split(/\s+/u)
    .filter((term) => term.length > 0);
}

/** 观察返回的元素摘要形状 */
function elementSummary(element: {
  token: string;
  controlType: string;
  name: string;
  bounds?: GuiBounds;
}): Record<string, unknown> {
  return {
    token: element.token,
    type: element.controlType,
    name: element.name,
    ...(element.bounds ? { bounds: element.bounds } : {}),
  };
}

/**
 * 执行 getState 观察并登记快照（gui_observe）
 *
 * @param call 已织入上下文的原生调用面
 * @param deps 工厂依赖
 * @param exec 执行上下文
 * @param args 模型参数
 * @returns 快照摘要与元素列表
 */
async function runObserve(call: GuiBoundCall, deps: GuiToolDeps, exec: GuiToolExec | undefined, args: Args): Promise<unknown> {
  requireField(args.appHandle, 'appHandle');
  const params: Args = { appHandle: args.appHandle };
  if (args.windowId !== undefined) {
    params.windowId = args.windowId;
  }
  for (const key of ['includeMenus', 'details', 'maxElements', 'maxDepth'] as const) {
    if (args[key] !== undefined) {
      params[key] = args[key];
    }
  }
  const state = (await call({ method: 'getState', params })) as Record<string, unknown>;
  if (!isRecord(state) || typeof state.snapshotId !== 'string') {
    throw new GuiToolError('NATIVE_FAILED', 'getState 返回值缺少 snapshotId');
  }
  const agent = requireAgent(exec);
  const { snapshot, elements } = deps.store.createSnapshot(agent, {
    appHandle: typeof state.appHandle === 'string' ? state.appHandle : String(args.appHandle),
    ...(typeof state.windowId === 'string' ? { windowId: state.windowId } : {}),
    providerSnapshotId: state.snapshotId,
    tree: typeof state.tree === 'string' ? state.tree : '',
  });
  const terms = splitQueryTermsSafe(args.query);
  const matched = terms.length > 0
    ? elements.filter((element) => terms.every((term) => element.searchText.includes(term)))
    : elements;
  return {
    snapshot: snapshot.key,
    expiresAt: snapshot.expiresAt,
    truncated: state.truncated === true,
    elements: matched.map(elementSummary),
  };
}

/**
 * 执行 zoom 截图裁剪（gui_zoom）
 *
 * @param call 已织入上下文的原生调用面
 * @param deps 工厂依赖
 * @param exec 执行上下文
 * @param args 模型参数
 * @returns zoom 元数据（含坐标换算元信息）
 */
async function runZoom(call: GuiBoundCall, deps: GuiToolDeps, exec: GuiToolExec | undefined, args: Args): Promise<unknown> {
  requireField(args.appHandle, 'appHandle');
  requireField(args.windowId, 'windowId');
  if (!isRecord(args.region)) {
    throw new GuiToolError('INVALID_ARGUMENT', '缺少 region{x,y,width,height}');
  }
  if (!deps.cropImage) {
    throw new GuiToolError('CROP_UNAVAILABLE', '宿主未注入截图裁剪实现');
  }
  const raw = await call({
    method: 'screenshot',
    params: { appHandle: args.appHandle, windowId: args.windowId },
  });
  const shot = parseScreenshot(raw);
  const crop = clampCropRegion(args.region as unknown as GuiBounds, shot.pixelWidth, shot.pixelHeight);
  const cropped = await deps.cropImage({ data: Buffer.from(shot.data, 'base64'), region: crop });
  const agent = requireAgent(exec);
  const zoomRecord = deps.store.createZoom(agent, {
    appHandle: String(args.appHandle),
    windowId: shot.windowId,
    screenshot: {
      pixelWidth: shot.pixelWidth,
      pixelHeight: shot.pixelHeight,
      bounds: shot.bounds,
    },
    crop,
    output: { width: cropped.width, height: cropped.height },
  });
  return {
    zoomId: zoomRecord.zoomId,
    expiresAt: zoomRecord.expiresAt,
    screenshot: {
      pixelWidth: cropped.width,
      pixelHeight: cropped.height,
      region: crop,
      source: {
        pixelWidth: shot.pixelWidth,
        pixelHeight: shot.pixelHeight,
        windowBounds: shot.bounds,
      },
    },
    imageData: Buffer.from(cropped.data).toString('base64'),
    mimeType: 'image/png',
  };
}

/**
 * 执行点击族（click/right_click/double_click 共用）
 *
 * @param deps 工厂依赖
 * @param exec 执行上下文
 * @param args 模型参数
 * @param button 鼠标键
 * @param clickCount 连击次数
 * @returns 原生动作结果
 */
async function runClickFamily(
  call: GuiBoundCall,
  deps: GuiToolDeps,
  exec: GuiToolExec | undefined,
  args: Args,
  button: 'left' | 'right',
  clickCount: 1 | 2,
): Promise<unknown> {
  const hasElement = typeof args.element === 'string' && args.element !== '';
  const hasPoint = isRecord(args.point);
  if (!hasElement && !hasPoint) {
    throw new GuiToolError('INVALID_ARGUMENT', '缺少落点参数（element 或 point）');
  }
  const params: Args = pickPassThrough(args);
  if (hasElement) {
    Object.assign(params, resolvePointTarget(deps.store, requireAgent(exec), { element: args.element as string }));
  } else {
    Object.assign(params, resolvePointTarget(deps.store, requireAgent(exec), args.point as GuiPointRef));
  }
  if (params.mouseButton === undefined) {
    params.mouseButton = button;
  }
  // info 连击次数恒置：原生协议 clickCount 可选，显式传达单击/双击语义
  params.clickCount = clickCount;
  return await runNested(call, 'click', params);
}

/**
 * 执行 drag（gui_drag）
 *
 * @param call 已织入上下文的原生调用面
 * @param deps 工厂依赖
 * @param exec 执行上下文
 * @param args 模型参数（from/to 落点）
 * @returns 原生动作结果
 */
async function runDrag(call: GuiBoundCall, deps: GuiToolDeps, exec: GuiToolExec | undefined, args: Args): Promise<unknown> {
  requireField(args.appHandle, 'appHandle');
  requireField(args.windowId, 'windowId');
  const agent = requireAgent(exec);
  const from = resolvePointTarget(deps.store, agent, args.from as GuiPointRef);
  const to = resolvePointTarget(deps.store, agent, args.to as GuiPointRef);
  const params: Args = {
    ...pickPassThrough(args),
    appHandle: args.appHandle,
    windowId: args.windowId,
    fromX: from.x,
    fromY: from.y,
    toX: to.x,
    toY: to.y,
  };
  return await runNested(call, 'drag', params);
}

/** 归一滚动行数（缺省 0；越界夹到 ±10） */
function normalizeDelta(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  return Math.max(-10, Math.min(10, Math.round(value)));
}

/**
 * 执行 scroll（gui_scroll）
 *
 * @param call 已织入上下文的原生调用面
 * @param deps 工厂依赖
 * @param exec 执行上下文
 * @param args 模型参数
 * @returns 原生动作结果
 */
async function runScroll(call: GuiBoundCall, deps: GuiToolDeps, exec: GuiToolExec | undefined, args: Args): Promise<unknown> {
  requireField(args.appHandle, 'appHandle');
  requireField(args.windowId, 'windowId');
  const params: Args = {
    appHandle: args.appHandle,
    windowId: args.windowId,
    x: requireNumber(args.x, 'x'),
    y: requireNumber(args.y, 'y'),
    deltaLinesX: normalizeDelta(args.deltaLinesX),
    deltaLinesY: normalizeDelta(args.deltaLinesY),
  };
  return await runNested(call, 'scroll', params);
}

/**
 * 执行按键（gui_key → pressKey）
 *
 * @param call 已织入上下文的原生调用面
 * @param deps 工厂依赖
 * @param exec 执行上下文
 * @param args 模型参数
 * @returns 原生动作结果
 */
async function runKey(call: GuiBoundCall, deps: GuiToolDeps, exec: GuiToolExec | undefined, args: Args): Promise<unknown> {
  requireField(args.appHandle, 'appHandle');
  requireField(args.key, 'key');
  const params: Args = {
    ...pickPassThrough(args),
    appHandle: args.appHandle,
    ...(args.windowId !== undefined ? { windowId: args.windowId } : {}),
    key: args.key,
    ...(Array.isArray(args.modifiers) ? { modifiers: args.modifiers } : {}),
  };
  return await runNested(call, 'pressKey', params);
}

/**
 * 执行文本输入（gui_type → typeText）
 *
 * @param call 已织入上下文的原生调用面
 * @param deps 工厂依赖
 * @param exec 执行上下文
 * @param args 模型参数
 * @returns 原生动作结果
 */
async function runType(call: GuiBoundCall, deps: GuiToolDeps, exec: GuiToolExec | undefined, args: Args): Promise<unknown> {
  requireField(args.appHandle, 'appHandle');
  requireField(args.text, 'text');
  const params: Args = {
    ...pickPassThrough(args),
    appHandle: args.appHandle,
    ...(args.windowId !== undefined ? { windowId: args.windowId } : {}),
    text: args.text,
  };
  return await runNested(call, 'typeText', params);
}

/**
 * 执行赋值（gui_set_value → setValue，元素 token 落点）
 *
 * @param call 已织入上下文的原生调用面
 * @param deps 工厂依赖
 * @param exec 执行上下文
 * @param args 模型参数
 * @returns 原生动作结果
 */
async function runSetValue(call: GuiBoundCall, deps: GuiToolDeps, exec: GuiToolExec | undefined, args: Args): Promise<unknown> {
  requireField(args.element, 'element');
  requireField(args.value, 'value');
  const target = resolvePointTarget(deps.store, requireAgent(exec), { element: args.element as string });
  const params: Args = {
    ...pickPassThrough(args),
    ...target,
    value: args.value,
  };
  return await runNested(call, 'setValue', params);
}

/**
 * 执行应用启动（gui_launch → getApp + launchApp）
 *
 * @param call 已织入上下文的原生调用面
 * @param deps 工厂依赖
 * @param exec 执行上下文
 * @param args 模型参数（selector：应用 id/名称/bundleId/PID）
 * @returns 应用信息与 launched 标记
 */
async function runLaunch(call: GuiBoundCall, deps: GuiToolDeps, exec: GuiToolExec | undefined, args: Args): Promise<unknown> {
  requireField(args.selector, 'selector');
  const prepared = (await runNested(call, 'getApp', { selector: args.selector })) as Record<string, unknown>;
  if (!isRecord(prepared) || typeof prepared.appHandle !== 'string') {
    throw new GuiToolError('NATIVE_FAILED', 'getApp 返回值缺少 appHandle');
  }
  const launched = (await runNested(call, 'launchApp', { appHandle: prepared.appHandle })) as Record<string, unknown>;
  return { ...(isRecord(launched) ? launched : { appHandle: prepared.appHandle }), launched: true };
}

/**
 * 执行窗口清单（gui_list_windows → listWindows）
 *
 * @param call 已织入上下文的原生调用面
 * @param deps 工厂依赖
 * @param exec 执行上下文
 * @param args 模型参数
 * @returns 窗口列表
 */
async function runListWindows(call: GuiBoundCall, deps: GuiToolDeps, exec: GuiToolExec | undefined, args: Args): Promise<unknown> {
  requireField(args.appHandle, 'appHandle');
  return await runNested(call, 'listWindows', { appHandle: args.appHandle });
}

/**
 * 执行应用发现（gui_desktop → findApps）
 *
 * @param call 已织入上下文的原生调用面
 * @param deps 工厂依赖
 * @param exec 执行上下文
 * @param args 模型参数（query 缺省为全量）
 * @returns 应用列表
 */
async function runDesktop(call: GuiBoundCall, deps: GuiToolDeps, exec: GuiToolExec | undefined, args: Args): Promise<unknown> {
  const query = typeof args.query === 'string' && args.query.trim() !== '' ? args.query : null;
  const apps = await runNested(call, 'findApps', { query });
  return { apps };
}

/** 渲染截图像素值（zoom 用：元数据文本 + 图片块） */
function renderScreenshotValue(
  _args: unknown,
  value: unknown,
): Array<Record<string, unknown>> {
  if (!isRecord(value)) {
    return [{ type: 'text', text: JSON.stringify(value ?? null) }];
  }
  const { imageData, mimeType, ...metadata } = value as Record<string, unknown>;
  const blocks: Array<Record<string, unknown>> = [{ type: 'text', text: JSON.stringify(metadata) }];
  if (typeof imageData === 'string' && imageData !== '') {
    blocks.push({ type: 'image', data: imageData, mimeType: typeof mimeType === 'string' ? mimeType : 'image/png' });
  }
  return blocks;
}

/** 渲染纯 JSON 文本值（非截图类工具） */
function renderTextValue(_args: unknown, value: unknown): Array<Record<string, unknown>> {
  return [{ type: 'text', text: JSON.stringify(value ?? null) }];
}

/** object schema 快捷构造（全部字段可选） */
function objectSchema(properties: Record<string, unknown>, required: string[] = []): Record<string, unknown> {
  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
    additionalProperties: false,
  };
}

/** 通用落点参数 schema 片段 */
const TARGET_ELEMENT_SCHEMA = {
  element: { type: 'string', description: 'gui_observe 返回的元素 token（如 e3）' },
} as const;

/** 坐标参数 schema 片段 */
const COORD_SCHEMA = {
  appHandle: { type: 'string', description: '应用句柄（gui_launch/gui_desktop 返回）' },
  windowId: { type: 'string', description: '窗口 id' },
  x: { type: 'number', description: '截图像素 x（zoom 图内坐标时须带 zoomId）' },
  y: { type: 'number', description: '截图像素 y（zoom 图内坐标时须带 zoomId）' },
} as const;

/** systemInput 透传 schema 片段 */
const SYSTEM_INPUT_SCHEMA = {
  useSystemInput: {
    type: 'boolean',
    description: 'true 时使用系统键鼠输入（前台真实操作）；缺省走后台模拟',
  },
} as const;

/**
 * 创建 13 个结构化 GUI 工具定义
 *
 * @param deps 工厂依赖（快照存储/原生调用面/裁剪实现）
 * @returns 工具名 → 定义映射
 */
export function createGuiToolDefinitions(deps: GuiToolDeps): Record<GuiToolName, GuiToolDefinition> {
  /** 是否向模型暴露系统键鼠参数（仅当允许请求系统键鼠时为 true） */
  const systemInputAllowed = deps.systemInput !== false;
  /** 系统键鼠参数片段（不允许时为空对象，模型看不到也传不进该参数） */
  const systemInputSchema = systemInputAllowed ? SYSTEM_INPUT_SCHEMA : {};
  /**
   * 构造已织入执行上下文的原生调用面（每个 execute 调用独立一份）
   *
   * @param exec 执行上下文
   * @returns 绑定 agent/signal/forward 的调用面
   */
  const bindCall = (exec: GuiToolExec | undefined): GuiBoundCall => async (request) =>
    await deps.callCua(request, {
      agent: exec?.agent,
      signal: exec?.signal,
      forward: (nested) => {
        if (exec?.deferContext && Array.isArray(nested.additionalContexts)) {
          for (const context of nested.additionalContexts) {
            exec.deferContext(context);
          }
        }
        if (nested.concluded === true && exec?.concludeTurn) {
          exec.concludeTurn();
        }
      },
    });
  /** 工具定义装配快捷入口（统一 render/execute 包装） */
  const define = (
    name: GuiToolName,
    description: string,
    parameters: Record<string, unknown>,
    run: (call: GuiBoundCall, exec: GuiToolExec | undefined, args: Args) => Promise<unknown>,
    render?: (args: unknown, value: unknown) => Array<Record<string, unknown>>,
  ): GuiToolDefinition => ({
    name,
    description,
    parameters,
    output: { schema: {}, render: render ?? renderTextValue },
    execute: async (rawArgs: unknown, exec: GuiToolExec) =>
      await run(bindCall(exec), exec, (rawArgs ?? {}) as Args),
  });
  /** 通用落点（元素或坐标二选一） */
  const clickTarget = {
    ...TARGET_ELEMENT_SCHEMA,
    point: objectSchema({
      ...COORD_SCHEMA,
      zoomId: { type: 'string', description: 'gui_zoom 返回的 zoomId；提供时 x/y 为 zoom 图内坐标' },
    }, ['x', 'y']),
  };
  return {
    gui_observe: define(
      'gui_observe',
      '读取应用窗口的无障碍树并生成带元素 token 的快照。返回元素列表（token/类型/名称/边界），供点击与赋值引用；快照过期（约 5 分钟）后重新调用。',
      objectSchema({
        appHandle: { type: 'string', description: '应用句柄' },
        windowId: { type: 'string', description: '窗口 id（缺省读焦点窗口）' },
        query: { type: 'string', description: '空格分隔的过滤关键词（命中名称/类型/文本值）' },
        details: { type: 'boolean', description: 'true 时元素带全局边界' },
        includeMenus: { type: 'boolean', description: 'true 时展开菜单内容' },
      }, ['appHandle']),
      (call, exec, args) => runObserve(call, deps, exec, args),
    ),
    gui_zoom: define(
      'gui_zoom',
      '截取窗口截图并裁剪指定区域放大观察。返回图内坐标（配合 zoomId 用于精确点击），坐标元数据含换算比例。',
      objectSchema({
        appHandle: { type: 'string', description: '应用句柄' },
        windowId: { type: 'string', description: '窗口 id' },
        region: objectSchema({
          x: { type: 'number', description: '区域左上角 x（原截图像素）' },
          y: { type: 'number', description: '区域左上角 y' },
          width: { type: 'number', description: '区域宽度' },
          height: { type: 'number', description: '区域高度' },
        }, ['x', 'y', 'width', 'height']),
      }, ['appHandle', 'windowId', 'region']),
      (call, exec, args) => runZoom(call, deps, exec, args),
      renderScreenshotValue,
    ),
    gui_click: define(
      'gui_click',
      systemInputAllowed
        ? '在元素或坐标处单击。优先元素 token（后台无障碍点击）；仅 hover/前台控件才用坐标 + useSystemInput。'
        : '在元素或坐标处单击。优先元素 token（后台无障碍点击）；仅 hover/前台控件才用坐标。',
      objectSchema({ ...clickTarget, ...systemInputSchema, mouseButton: { type: 'string', enum: ['left', 'right', 'middle'], description: '鼠标键（缺省 left）' } }),
      (call, exec, args) => runClickFamily(call, deps, exec, args, 'left', 1),
    ),
    gui_right_click: define(
      'gui_right_click',
      '在元素或坐标处右键单击（打开上下文菜单）。',
      objectSchema({ ...clickTarget, ...systemInputSchema }),
      (call, exec, args) => runClickFamily(call, deps, exec, args, 'right', 1),
    ),
    gui_double_click: define(
      'gui_double_click',
      '在元素或坐标处双击（进入编辑/打开项）。',
      objectSchema({ ...clickTarget, ...systemInputSchema }),
      (call, exec, args) => runClickFamily(call, deps, exec, args, 'left', 2),
    ),
    gui_drag: define(
      'gui_drag',
      '在窗口内从起点拖拽到终点（移动/缩放控件）。坐标为截图像素；zoom 图内坐标须带 zoomId。',
      objectSchema({
        appHandle: { type: 'string', description: '应用句柄' },
        windowId: { type: 'string', description: '窗口 id' },
        from: objectSchema({ ...COORD_SCHEMA, zoomId: { type: 'string', description: 'zoom 标识（可选）' } }, ['x', 'y']),
        to: objectSchema({ ...COORD_SCHEMA, zoomId: { type: 'string', description: 'zoom 标识（可选）' } }, ['x', 'y']),
        ...systemInputSchema,
      }, ['appHandle', 'windowId', 'from', 'to']),
      (call, exec, args) => runDrag(call, deps, exec, args),
    ),
    gui_scroll: define(
      'gui_scroll',
      '在窗口坐标处滚动（行数 -10..10）。',
      objectSchema({
        appHandle: { type: 'string', description: '应用句柄' },
        windowId: { type: 'string', description: '窗口 id' },
        x: { type: 'number', description: '滚动中心 x（截图像素）' },
        y: { type: 'number', description: '滚动中心 y' },
        deltaLinesX: { type: 'number', description: '横向滚动行数（-10..10，缺省 0）' },
        deltaLinesY: { type: 'number', description: '纵向滚动行数（-10..10，缺省 0）' },
        ...systemInputSchema,
      }, ['appHandle', 'windowId', 'x', 'y']),
      (call, exec, args) => runScroll(call, deps, exec, args),
    ),
    gui_key: define(
      'gui_key',
      '向应用发送按键（Enter/Tab/Esc/方向键等，可带修饰键）。',
      objectSchema({
        appHandle: { type: 'string', description: '应用句柄' },
        windowId: { type: 'string', description: '窗口 id（可选）' },
        key: { type: 'string', description: '键名（如 Enter、Tab、Escape）' },
        modifiers: { type: 'array', items: { type: 'string' }, description: '修饰键（Ctrl/Shift 等）' },
        ...systemInputSchema,
      }, ['appHandle', 'key']),
      (call, exec, args) => runKey(call, deps, exec, args),
    ),
    gui_type: define(
      'gui_type',
      '向应用输入文本（模拟键盘逐字输入）。',
      objectSchema({
        appHandle: { type: 'string', description: '应用句柄' },
        windowId: { type: 'string', description: '窗口 id（可选）' },
        text: { type: 'string', description: '输入文本' },
        ...systemInputSchema,
      }, ['appHandle', 'text']),
      (call, exec, args) => runType(call, deps, exec, args),
    ),
    gui_set_value: define(
      'gui_set_value',
      '通过无障碍接口直接设置元素值（最不打扰；提交可能仍需 gui_key 回车确认）。',
      objectSchema({
        ...TARGET_ELEMENT_SCHEMA,
        value: { description: '要设置的值（字符串或 JSON 值）' },
      }, ['element', 'value']),
      (call, exec, args) => runSetValue(call, deps, exec, args),
    ),
    gui_list_windows: define(
      'gui_list_windows',
      '列出应用当前全部顶层窗口（含标题与边界）；弹窗/对话框是独立窗口，操作前先刷新清单。',
      objectSchema({
        appHandle: { type: 'string', description: '应用句柄' },
      }, ['appHandle']),
      (call, exec, args) => runListWindows(call, deps, exec, args),
    ),
    gui_desktop: define(
      'gui_desktop',
      '按名称/关键词发现桌面应用（返回 appHandle 供后续工具引用）。',
      objectSchema({
        query: { type: 'string', description: '应用名称/关键词（缺省全量）' },
      }),
      (call, exec, args) => runDesktop(call, deps, exec, args),
    ),
    gui_launch: define(
      'gui_launch',
      '选择并启动/激活应用（返回 appHandle）；已运行时仅取得句柄。',
      objectSchema({
        selector: { type: 'string', description: '应用 id、显示名、bundleId 或 PID' },
      }, ['selector']),
      (call, exec, args) => runLaunch(call, deps, exec, args),
    ),
  };
}
