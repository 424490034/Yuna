// info 统一浏览器动作映射器：把模型侧 6 动作契约翻译为内置 playwright 入参。

/** close 动作标记：内置窗口关闭由 browserControl 派发，不经 playwright */
export const BUILTIN_ACTION_CLOSE = '__closeAction';

/** 映射失败结果：携带模型可读原因 */
export interface BuiltinActionMapFailure {
  /** 失败标记 */
  ok: false;
  /** 模型可读失败原因 */
  reason: string;
}

/** 映射成功结果：close 返回专用标记，其余返回 playwright 入参 */
export interface BuiltinActionMapSuccess {
  /** 成功标记 */
  ok: true;
  /** playwright 动作入参 */
  args: Record<string, unknown>;
  /** close 动作专用标记 */
  closeAction?: typeof BUILTIN_ACTION_CLOSE;
}

/** 映射结果联合类型 */
export type BuiltinActionMapResult = BuiltinActionMapFailure | BuiltinActionMapSuccess;

/** 安全读取普通对象字段 */
function readField(request: unknown, key: string): unknown {
  if (request && typeof request === 'object' && !Array.isArray(request)) {
    return (request as Record<string, unknown>)[key];
  }
  return undefined;
}

/** 读取字符串字段：空串按缺失处理 */
function readString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  return undefined;
}

/** 读取数字字段 */
function readNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return undefined;
}

/** 读取布尔字段 */
function readBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') {
    return value;
  }
  return undefined;
}

/** 构造映射失败结果 */
function mapFailure(reason: string): BuiltinActionMapResult {
  return { ok: false, reason };
}

/** 复制可选字符串字段 */
function copyOptionalString(
  target: Record<string, unknown>,
  source: unknown,
  sourceKey: string,
  targetKey: string,
): void {
  const value = readString(readField(source, sourceKey));
  if (value !== undefined) {
    target[targetKey] = value;
  }
}

/** 复制可选数字字段 */
function copyOptionalNumber(
  target: Record<string, unknown>,
  source: unknown,
  sourceKey: string,
  targetKey: string,
): void {
  const value = readNumber(readField(source, sourceKey));
  if (value !== undefined) {
    target[targetKey] = value;
  }
}

/** 映射 status 动作 */
function mapStatusAction(): BuiltinActionMapResult {
  return { ok: true, args: { action: 'status' } };
}

/** 映射 open 动作为 playwright navigate */
function mapOpenAction(request: unknown): BuiltinActionMapResult {
  const url = readString(readField(request, 'url'));
  if (!url) {
    return mapFailure('open 动作缺少 url 参数。');
  }
  return { ok: true, args: { action: 'navigate', url } };
}

/** 映射 snapshot 动作 */
function mapSnapshotAction(): BuiltinActionMapResult {
  return { ok: true, args: { action: 'snapshot' } };
}

/** 映射 screenshot 动作的路径与整页参数 */
function mapScreenshotAction(request: unknown): BuiltinActionMapResult {
  const args: Record<string, unknown> = { action: 'screenshot' };
  const fullPage = readBoolean(readField(request, 'full_page'));
  if (fullPage !== undefined) {
    args.full_page = fullPage;
  }
  copyOptionalString(args, request, 'path', 'file_path');
  return { ok: true, args };
}

/** 映射 act click：保留选择器、角色、名称与文本 */
function mapActClick(target: Record<string, unknown>, request: unknown): void {
  copyOptionalString(target, request, 'selector', 'selector');
  copyOptionalString(target, request, 'role', 'role');
  copyOptionalString(target, request, 'name', 'name');
  copyOptionalString(target, request, 'text', 'text');
}

/** 映射 act fill：模型 value 字段翻译为 playwright text */
function mapActFill(target: Record<string, unknown>, request: unknown): BuiltinActionMapResult {
  const value = readString(readField(request, 'value'));
  if (!value) {
    return mapFailure('fill 操作缺少 value 参数。');
  }
  copyOptionalString(target, request, 'selector', 'selector');
  copyOptionalString(target, request, 'role', 'role');
  copyOptionalString(target, request, 'name', 'name');
  target.text = value;
  return { ok: true, args: { action: 'fill', ...target } };
}

/** 映射 act press_key */
function mapActPressKey(request: unknown): BuiltinActionMapResult {
  const key = readString(readField(request, 'key'));
  if (!key) {
    return mapFailure('press_key 操作缺少 key 参数。');
  }
  return { ok: true, args: { action: 'press_key', key } };
}

/** 映射 act hover：保留定位字段 */
function mapActHover(target: Record<string, unknown>, request: unknown): void {
  copyOptionalString(target, request, 'selector', 'selector');
  copyOptionalString(target, request, 'role', 'role');
  copyOptionalString(target, request, 'name', 'name');
  copyOptionalString(target, request, 'text', 'text');
}

/** 映射 act scroll：value 为纵向偏移字符串，须可转数字 */
function mapActScroll(request: unknown): BuiltinActionMapResult {
  const rawValue = readString(readField(request, 'value'));
  if (!rawValue) {
    return mapFailure('scroll 操作缺少 value 参数。');
  }
  const deltaY = Number(rawValue);
  if (!Number.isFinite(deltaY)) {
    return mapFailure('scroll 操作 value 必须是数字。');
  }
  return { ok: true, args: { action: 'scroll', delta_y: deltaY } };
}

/** 映射 act wait：转为 playwright wait_for，可选文本与超时 */
function mapActWait(target: Record<string, unknown>, request: unknown): BuiltinActionMapResult {
  const waitArgs: Record<string, unknown> = { action: 'wait_for' };
  copyOptionalString(waitArgs, request, 'text', 'text');
  copyOptionalNumber(waitArgs, request, 'timeout_ms', 'timeout_ms');
  return { ok: true, args: waitArgs };
}

/** 映射 act navigate */
function mapActNavigate(request: unknown): BuiltinActionMapResult {
  const url = readString(readField(request, 'url'));
  if (!url) {
    return mapFailure('navigate 操作缺少 url 参数。');
  }
  return { ok: true, args: { action: 'navigate', url } };
}

/** 映射 act 动作：按 operation 分派到对应映射器 */
function mapActAction(request: unknown): BuiltinActionMapResult {
  const operation = readString(readField(request, 'operation'));
  if (!operation) {
    return mapFailure('act 动作缺少 operation 参数。');
  }
  const locatorTarget: Record<string, unknown> = {};
  if (operation === 'click') {
    mapActClick(locatorTarget, request);
    return { ok: true, args: { action: 'click', ...locatorTarget } };
  }
  if (operation === 'fill') {
    return mapActFill(locatorTarget, request);
  }
  if (operation === 'press_key') {
    return mapActPressKey(request);
  }
  if (operation === 'hover') {
    mapActHover(locatorTarget, request);
    return { ok: true, args: { action: 'hover', ...locatorTarget } };
  }
  if (operation === 'scroll') {
    return mapActScroll(request);
  }
  if (operation === 'wait') {
    return mapActWait(locatorTarget, request);
  }
  if (operation === 'navigate') {
    return mapActNavigate(request);
  }
  return mapFailure(`act 操作 ${operation} 不受支持。`);
}

/** 映射 close 动作：返回专用标记 */
function mapCloseAction(): BuiltinActionMapResult {
  return { ok: true, args: {}, closeAction: BUILTIN_ACTION_CLOSE };
}

/**
 * 将统一浏览器动作映射为内置 playwright 入参
 *
 * @param request 模型传入的统一动作参数
 * @returns 映射结果
 */
export function mapBuiltinBrowserAction(request: unknown): BuiltinActionMapResult {
  const action = readString(readField(request, 'action'));
  if (!action) {
    return mapFailure('浏览器动作缺少 action 参数。');
  }
  if (action === 'status') {
    return mapStatusAction();
  }
  if (action === 'open') {
    return mapOpenAction(request);
  }
  if (action === 'snapshot') {
    return mapSnapshotAction();
  }
  if (action === 'screenshot') {
    return mapScreenshotAction(request);
  }
  if (action === 'act') {
    return mapActAction(request);
  }
  if (action === 'close') {
    return mapCloseAction();
  }
  return mapFailure(`浏览器动作 ${action} 不受支持。`);
}
