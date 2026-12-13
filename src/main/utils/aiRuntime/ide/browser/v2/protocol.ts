// info Browser Relay v2 协议契约：扩展、原生消息主机与 relay 之间的消息形状与帧编解码
// info 本文件不依赖 Electron 与浏览器环境，主进程、扩展与单测共用同一份协议定义

import { isSelectOptionInput, type SelectOptionInput } from './selectOptions';

/** 扩展 side panel 能力协议版本 */
export const PANEL_PROTOCOL_VERSION = 2;

/** 扩展页面 overlay 能力协议版本 */
export const OVERLAY_PROTOCOL_VERSION = 2;

/** 扩展教学录制能力协议版本 */
export const TEACH_PROTOCOL_VERSION = 1;

/** 扩展下载配对能力协议版本 */
export const DOWNLOADS_PROTOCOL_VERSION = 1;

/** 扩展自更新重载能力协议版本 */
export const EXTENSION_RELOAD_PROTOCOL_VERSION = 1;

/** side panel 扩展能力协议版本 */
export const SIDE_PANEL_PROTOCOL_VERSION = 2;

/** 原生消息主机名（Chrome/Edge/Firefox 注册使用） */
export const BROWSER_RELAY_NATIVE_HOST_NAME = 'com.yuna.browser_relay';

/** 历史浏览器会话列表协议版本 */
export const PAST_SESSIONS_PROTOCOL_VERSION = 1;

/** 历史会话恢复协议版本 */
export const SESSION_RESUME_PROTOCOL_VERSION = 1;

/** 原生消息主机能力协议版本 */
export const NATIVE_HOST_PROTOCOL_VERSION = 1;

/** Chrome 原生消息单帧上限（MiB），超出走分片 */
export const NATIVE_MESSAGE_HOST_LIMIT_BYTES = 1024 * 1024;

/** relay 与扩展单帧安全上限：低于 Chrome 主机上限并留出余量 */
export const NATIVE_RELAY_FRAME_LIMIT_BYTES = 900 * 1024;

/** 分片字符数上限 */
export const NATIVE_RELAY_CHUNK_CHARS = 256 * 1024;

/** 浏览器标签快照 */
export interface TabSnapshot {
  /** Chrome 标签 id */
  tabId: number;
  /** 当前地址 */
  url: string;
  /** 标题 */
  title: string;
  /** 是否活动标签 */
  active: boolean;
  /** Chrome 是否已丢弃该标签 */
  discarded: boolean;
  /** 所属窗口 id */
  windowId: number;
  /** 是否固定标签 */
  pinned: boolean;
  /** 标签组 id，未分组为 -1 */
  groupId: number;
}

/** 一个可恢复的历史浏览器会话 */
export interface PanelPastSession {
  /** 会话文件路径，也是 resume 传递值 */
  path: string;
  /** 会话标识，运行中会话回填同一值 */
  id: string;
  /** 会话启动目录 */
  cwd: string;
  /** 会话标题，未命名为 null */
  title: string | null;
  /** 首条提示词，无内容为空串 */
  prompt: string;
  /** 最后写入时间（epoch ms） */
  modified: number;
}

/** relay 可下发给扩展的 RPC 请求 */
export type RelayRpcRequest =
  | { op: 'attach'; tabId: number; clearForeignFrames?: boolean }
  | { op: 'detach'; tabId: number }
  | {
      op: 'send';
      tabId: number;
      sessionId?: string;
      method: string;
      params?: Record<string, unknown>;
      clearForeignFrames?: boolean;
    }
  | { op: 'createTab'; url: string; active?: boolean }
  | { op: 'removeTab'; tabId: number }
  | { op: 'activateTab'; tabId: number }
  | { op: 'group'; tabIds: number[]; title: string; color: string }
  | { op: 'ungroup'; tabIds: number[] }
  | { op: 'findDownload'; guid: string }
  | { op: 'overlay'; tabId: number; action: OverlayAction }
  | { op: 'selectOptions'; tabId: number; selector: string; choices: SelectOptionInput[] }
  | { op: 'pageShot'; url: string; viewport?: { width: number; height: number }; timeoutMs?: number };

/** overlay 生命周期动作 */
export type OverlayAction = 'mount' | 'unmount' | 'hide' | 'show';

/** side panel 转发给 relay 的请求 */
export type PanelCall =
  | { op: 'collabHosts' }
  | { op: 'collabLink'; instanceId: string }
  | { op: 'installs' }
  | { op: 'pastSessions'; cwds: string[] };

/** 一个已登记的扩展安装目录 */
export interface PanelInstall {
  /** 安装目录 */
  dir: string;
  /** 最后写入的引擎版本，未写入为 null */
  version: string | null;
  /** 目录缺失或没有清单 */
  missing: boolean;
}

/** 下载配对查询结果 */
export type FoundDownload = {
  /** 文件名 */
  filename: string;
  /** 下载状态 */
  state: 'in_progress' | 'interrupted' | 'complete';
} | null;

/** relay 下发给扩展的消息 */
export type RelayToExtensionMessage =
  | ({ t: 'rpc'; id: number } & RelayRpcRequest)
  | { t: 'reload' }
  | { t: 'input'; tabId: number; input: OverlayInput }
  | { t: 'callResult'; id: number; ok: boolean; result?: unknown; error?: string };

/** 已确认的页面输入，供 overlay 绘制 */
export type OverlayInput =
  | { kind: 'move' | 'release' | 'wheel'; x: number; y: number }
  | {
      kind: 'press';
      x: number;
      y: number;
      button: 'left' | 'middle' | 'right' | 'back' | 'forward' | 'none';
      clickCount: number;
    }
  | { kind: 'key' };

/** 扩展上报给 relay 的消息 */
export type ExtensionToRelayMessage =
  | {
      t: 'hello';
      userAgent: string;
      browserVersion: string;
      tabs: TabSnapshot[];
      attachedTabIds: number[];
      discardedTabsProtocol?: number;
      instanceId?: string;
      browserSession?: string;
      ompVersion?: string;
      ompBuild?: string;
      reloadProtocol?: number;
      downloadsProtocol?: number;
      overlayProtocol?: number;
      panelProtocol?: number;
      teachProtocol?: number;
      pastSessionsProtocol?: number;
      sessionResumeProtocol?: number;
    }
  | { t: 'call'; id: number; call: PanelCall }
  | { t: 'busy'; busy: boolean }
  | {
      t: 'cdpEvent';
      tabId: number;
      sessionId?: string;
      method: string;
      params?: Record<string, unknown>;
    }
  | { t: 'detached'; tabId: number; reason: string; relayInitiated?: boolean }
  | { t: 'tabCreated'; tab: TabSnapshot }
  | { t: 'tabUpdated'; tab: TabSnapshot }
  | { t: 'tabRemoved'; tabId: number }
  | { t: 'download'; download: Record<string, unknown>; tabId?: number }
  | { t: 'framesHidden'; tabId: number; frames: Array<{ extensionId: string; path: string }> }
  | { t: 'rpcResult'; id: number; ok: boolean; result?: unknown; error?: string };

/** 扩展发给原生消息主机的消息 */
export type ToNativeHostMessage =
  | { t: 'open'; cwd: string; extensionId: string; resume?: string }
  | { t: 'link'; extensionId: string }
  | { t: 'rpc'; line: string }
  | { t: 'relay'; line: string };

/** 原生消息主机发给扩展的消息 */
export type FromNativeHostMessage =
  | { t: 'ready'; pid: number }
  | { t: 'rpc'; line: string }
  | { t: 'linked' }
  | { t: 'unlinked'; reason: string }
  | { t: 'relay'; line: string }
  | { t: 'chunk'; relay?: true; id: number; index: number; last: boolean; data: string }
  | { t: 'exit'; code: number | null; stderr: string };

/** 原生消息帧解码器 */
export class NativeMessageDecoder {
  /** 尚未消费的字节 */
  private buffer = new Uint8Array(0);

  /** 追加字节并返回已完成的完整消息 */
  push(bytes: Uint8Array): unknown[] {
    const joined = new Uint8Array(this.buffer.byteLength + bytes.byteLength);
    joined.set(this.buffer, 0);
    joined.set(bytes, this.buffer.byteLength);
    const messages: unknown[] = [];
    let offset = 0;
    while (joined.byteLength - offset >= 4) {
      const length = new DataView(joined.buffer, offset, 4).getUint32(0, true);
      if (length === 0) {
        throw new Error('原生消息帧长度为 0');
      }
      if (joined.byteLength - offset - 4 < length) {
        break;
      }
      const body = joined.subarray(offset + 4, offset + 4 + length);
      messages.push(JSON.parse(new TextDecoder().decode(body)));
      offset += 4 + length;
    }
    this.buffer = joined.slice(offset);
    return messages;
  }

  /** 尚未消费的字节数 */
  pendingBytes(): number {
    return this.buffer.byteLength;
  }
}

/** 编码一条原生消息帧（4 字节小端长度 + UTF-8 JSON） */
export function encodeNativeMessageFrame(message: unknown): Uint8Array {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  const frame = new Uint8Array(4 + body.byteLength);
  new DataView(frame.buffer).setUint32(0, body.byteLength, true);
  frame.set(body, 4);
  return frame;
}

/** 读取对象字段 */
function readRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** 判断是否为正整数 */
function isPositiveInteger(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/** 判断是否为非空字符串 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** 判断是否为可用的历史会话条目 */
export function isPanelPastSession(value: unknown): value is PanelPastSession {
  const record = readRecord(value);
  if (!record) {
    return false;
  }
  return (
    isNonEmptyString(record.path) &&
    isNonEmptyString(record.id) &&
    isNonEmptyString(record.cwd) &&
    (record.title === null || typeof record.title === 'string') &&
    typeof record.prompt === 'string' &&
    typeof record.modified === 'number' &&
    Number.isFinite(record.modified)
  );
}

/** 判断是否为合法的 side panel 请求 */
export function isPanelCall(value: unknown): value is PanelCall {
  const record = readRecord(value);
  if (!record || typeof record.op !== 'string') {
    return false;
  }
  switch (record.op) {
    case 'collabHosts':
    case 'installs':
      return true;
    case 'collabLink':
      return isNonEmptyString(record.instanceId);
    case 'pastSessions': {
      const cwds: unknown = record.cwds;
      return Array.isArray(cwds) && cwds.every((item) => isNonEmptyString(item));
    }
    default:
      return false;
  }
}

/** 判断是否为合法 relay RPC 请求 */
export function isRelayRpcRequest(value: unknown): value is RelayRpcRequest {
  const record = readRecord(value);
  if (!record || typeof record.op !== 'string') {
    return false;
  }
  switch (record.op) {
    case 'attach':
    case 'detach':
    case 'removeTab':
    case 'activateTab':
      return typeof record.tabId === 'number' && Number.isInteger(record.tabId);
    case 'send':
      return (
        typeof record.tabId === 'number' &&
        Number.isInteger(record.tabId) &&
        typeof record.method === 'string' &&
        record.method.length > 0
      );
    case 'createTab':
      return typeof record.url === 'string' && record.url.length > 0;
    case 'group':
      return (
        Array.isArray(record.tabIds) &&
        record.tabIds.every((item) => typeof item === 'number' && Number.isInteger(item)) &&
        typeof record.title === 'string' &&
        typeof record.color === 'string'
      );
    case 'ungroup':
      return (
        Array.isArray(record.tabIds) &&
        record.tabIds.every((item) => typeof item === 'number' && Number.isInteger(item))
      );
    case 'findDownload':
      return typeof record.guid === 'string' && record.guid.length > 0;
    case 'overlay':
      return (
        typeof record.tabId === 'number' &&
        Number.isInteger(record.tabId) &&
        (record.action === 'mount' ||
          record.action === 'unmount' ||
          record.action === 'hide' ||
          record.action === 'show')
      );
    case 'selectOptions':
      return (
        typeof record.tabId === 'number' &&
        Number.isInteger(record.tabId) &&
        typeof record.selector === 'string' &&
        record.selector.length > 0 &&
        Array.isArray(record.choices) &&
        record.choices.every(isSelectOptionInput)
      );
    case 'pageShot': {
      if (typeof record.url !== 'string' || record.url.length === 0) {
        return false;
      }
      if (record.viewport === undefined) {
        return true;
      }
      const viewport = readRecord(record.viewport);
      return Boolean(viewport) && isPositiveInteger(viewport?.width) && isPositiveInteger(viewport?.height);
    }
    default:
      return false;
  }
}

/** 判断是否为扩展上报的 hello 消息 */
export function isExtensionHello(value: unknown): value is Extract<ExtensionToRelayMessage, { t: 'hello' }> {
  const record = readRecord(value);
  if (!record || record.t !== 'hello') {
    return false;
  }
  if (
    typeof record.userAgent !== 'string' ||
    typeof record.browserVersion !== 'string' ||
    !Array.isArray(record.tabs) ||
    !Array.isArray(record.attachedTabIds)
  ) {
    return false;
  }
  // info 新增能力字段均为可选，旧扩展缺省或非法时不宣称具备该能力
  for (const key of ['pastSessionsProtocol', 'sessionResumeProtocol'] as const) {
    const version = record[key];
    if (version !== undefined && (typeof version !== 'number' || !Number.isInteger(version) || version < 0)) {
      return false;
    }
  }
  return true;
}

/** 判断是否为原生消息主机协议消息 */
export function isToNativeHostMessage(value: unknown): value is ToNativeHostMessage {
  const record = readRecord(value);
  if (!record || typeof record.t !== 'string') {
    return false;
  }
  if (record.t === 'open') {
    // info resume 为可选字段，存在时必须是会话路径字符串；旧消息缺省保持兼容
    return (
      typeof record.cwd === 'string' &&
      typeof record.extensionId === 'string' &&
      (record.resume === undefined || isNonEmptyString(record.resume))
    );
  }
  if (record.t === 'link') {
    return typeof record.extensionId === 'string' && record.extensionId.length > 0;
  }
  if (record.t === 'rpc' || record.t === 'relay') {
    return typeof record.line === 'string';
  }
  return false;
}

/** 判断是否为 relay 下发消息 */
export function isRelayToExtensionMessage(value: unknown): value is RelayToExtensionMessage {
  const record = readRecord(value);
  if (!record || typeof record.t !== 'string') {
    return false;
  }
  if (record.t === 'reload') {
    return true;
  }
  if (record.t === 'rpc') {
    return typeof record.id === 'number' && isRelayRpcRequest(record);
  }
  if (record.t === 'callResult') {
    return typeof record.id === 'number' && typeof record.ok === 'boolean';
  }
  if (record.t === 'input') {
    return typeof record.tabId === 'number' && Boolean(readRecord(record.input));
  }
  return false;
}

/** 扩展脚本盖章信息 */
export interface RelayExtensionStamp {
  /** 引擎版本 */
  ompVersion: string;
  /** 扩展构建标识，旧构建为 null */
  ompBuild: string | null;
}

/** 字符串字面量（兼容单引号与双引号） */
const STAMP_QUOTED_LITERAL = String.raw`(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')`;

/** 匹配版本常量行（单/双引号、任意位置；与构建行独立，互不强绑） */
const SCRIPT_VERSION_LINE = new RegExp(
  String.raw`^[ \t]*const[ \t]+OMP_INSTALL_VERSION[ \t]*=[ \t]*(${STAMP_QUOTED_LITERAL})[ \t]*;?`,
  'm',
);

/** 匹配构建常量行（单/双引号、任意位置；与版本行独立） */
const SCRIPT_BUILD_LINE = new RegExp(
  String.raw`^[ \t]*const[ \t]+OMP_INSTALL_BUILD[ \t]*=[ \t]*(${STAMP_QUOTED_LITERAL})[ \t]*;?`,
  'm',
);

/** 解析字符串字面量（单引号轻量解码，双引号走 JSON） */
function parseStampLiteral(literal: string): string | undefined {
  if (literal.startsWith('"')) {
    try {
      const value: unknown = JSON.parse(literal);
      return typeof value === 'string' ? value : undefined;
    } catch {
      return undefined;
    }
  }
  return literal.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, '\\');
}

/** 读取扩展脚本顶部的版本戳（版本行必填、构建行可选，二者可不相邻） */
export function readRelayExtensionStamp(script: string): RelayExtensionStamp | null {
  const versionMatch = SCRIPT_VERSION_LINE.exec(script);
  if (!versionMatch) {
    return null;
  }
  const ompVersion = parseStampLiteral(versionMatch[1]);
  if (ompVersion === undefined || ompVersion.trim().length === 0) {
    return null;
  }
  const buildMatch = SCRIPT_BUILD_LINE.exec(script);
  const parsedBuild = buildMatch ? parseStampLiteral(buildMatch[1]) : undefined;
  const ompBuild =
    parsedBuild !== undefined && parsedBuild.trim().length > 0 ? parsedBuild.trim() : null;
  return { ompVersion: ompVersion.trim(), ompBuild };
}

/** 为扩展脚本写入版本与构建戳（已有则原位替换，缺失才补，保证各仅一条声明） */
export function stampRelayExtensionScript(
  script: string,
  ompVersion: string,
  ompBuild: string,
): string {
  const versionLine = `const OMP_INSTALL_VERSION = ${JSON.stringify(ompVersion)};`;
  const buildLine = `const OMP_INSTALL_BUILD = ${JSON.stringify(ompBuild)};`;
  let next = SCRIPT_VERSION_LINE.test(script)
    ? script.replace(SCRIPT_VERSION_LINE, versionLine)
    : `${versionLine}\n${script}`;
  next = SCRIPT_BUILD_LINE.test(next)
    ? next.replace(SCRIPT_BUILD_LINE, buildLine)
    : next.replace(versionLine, `${versionLine}\n${buildLine}`);
  return next;
}

/** 把一条超长 relay 行拆成原生消息帧 */
export function splitRelayLine(
  t: 'rpc' | 'relay',
  line: string,
  chunkId: number,
): FromNativeHostMessage[] {
  const whole: FromNativeHostMessage = { t, line };
  if (Buffer.byteLength(JSON.stringify(whole), 'utf8') <= NATIVE_RELAY_FRAME_LIMIT_BYTES) {
    return [whole];
  }
  const frames: FromNativeHostMessage[] = [];
  let start = 0;
  while (start < line.length) {
    let end = Math.min(line.length, start + NATIVE_RELAY_CHUNK_CHARS);
    for (;;) {
      const last = line.charCodeAt(end - 1);
      if (end < line.length && last >= 0xd800 && last <= 0xdbff) {
        end -= 1;
      }
      const frame: FromNativeHostMessage = {
        t: 'chunk',
        ...(t === 'relay' ? { relay: true } : {}),
        id: chunkId,
        index: frames.length,
        last: end === line.length,
        data: line.slice(start, end),
      };
      if (Buffer.byteLength(JSON.stringify(frame), 'utf8') <= NATIVE_RELAY_FRAME_LIMIT_BYTES) {
        frames.push(frame);
        break;
      }
      end = start + Math.max(1, Math.floor((end - start) / 2));
    }
    start = end;
  }
  return frames;
}

/** 分片重组器 */
export class RelayChunkAssembler {
  /** 正在重组的分片 */
  private readonly pending = new Map<number, string[]>();

  /** 追加一个分片，返回完整行或 null */
  push(frame: Extract<FromNativeHostMessage, { t: 'chunk' }>): string | null {
    const parts = this.pending.get(frame.id) ?? [];
    parts[frame.index] = frame.data;
    if (!frame.last) {
      this.pending.set(frame.id, parts);
      return null;
    }
    this.pending.delete(frame.id);
    return parts.join('');
  }

  /** 清空未完成分片 */
  reset(): void {
    this.pending.clear();
  }
}
