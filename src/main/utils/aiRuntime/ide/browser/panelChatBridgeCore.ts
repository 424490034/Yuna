// info 浏览器侧栏对话桥纯逻辑核心：入站帧校验、op 派发、IDE 线程事件映射
// info 通过 ports 注入线程/发送/中断/模型能力，便于单测且不直接依赖 Electron 或原生消息通道

import type { PanelTheme } from './panelTheme';

/** 面板可选模型 */
export interface PanelChatModel {
  /** 模型 id */
  id: string;
  /** 提供方 */
  provider: string;
  /** 展示名 */
  name: string;
  /** 唯一键（provider/id） */
  key: string;
}

/** 面板发送时携带的标签页上下文 */
export interface PanelTabContext {
  /** Chrome 标签 id */
  tabId: number;
  /** 当前地址 */
  url?: string;
  /** 标题 */
  title?: string;
}

/** 历史会话摘要 */
export interface PanelPastSession {
  /** 线程 id */
  id: string;
  /** 工作区根 */
  cwd: string;
  /** 标题 */
  title: string;
  /** 首条用户消息摘要 */
  prompt: string;
  /** 更新时间（毫秒） */
  modified: number;
}

/** 面板发送携带的图片附件（base64，无 data: 前缀） */
export interface PanelSendImage {
  /** base64 编码的图片字节（不含 data URL 前缀） */
  data: string;
  /** MIME 类型（image/*） */
  mimeType: string;
}

/** 打开会话入参 */
export interface PanelOpenInput {
  /** 工作目录 */
  cwd: string;
  /** 会话标题 */
  title: string;
  /** 绑定标签 */
  tabIds?: number[];
  /** 恢复的历史会话标识 */
  resume?: string;
}

/** 发送入参 */
export interface PanelSendInput {
  /** 会话键（= IDE 线程 id） */
  sessionKey: string;
  /** 文本内容 */
  text: string;
  /** 指定模型键（provider/id），缺省沿用会话默认 */
  model?: string;
  /** 图片附件 */
  images?: PanelSendImage[];
  /** 上传图片附件（走 image_ref 部件通道） */
  uploads?: PanelSendImage[];
  /** 标签上下文 */
  tabContext?: PanelTabContext;
}

/** 面板发往主进程的入站帧 */
export type PanelInboundFrame =
  | ({ op: 'open' } & PanelOpenInput)
  | ({ op: 'send' } & PanelSendInput)
  | { op: 'cancel'; sessionKey: string }
  | { op: 'models' }
  | { op: 'pastSessions'; cwds: string[] };

/** 主进程回推面板的出站帧 */
export type PanelOutboundFrame =
  | {
      op: 'ready';
      sessionKey: string;
      models: PanelChatModel[];
      workspaceRoot?: string;
      theme?: PanelTheme;
    }
  | ({ op: 'theme' } & PanelTheme)
  | { op: 'delta'; sessionKey: string; text: string; kind: 'text' | 'thinking' }
  | { op: 'done'; sessionKey: string; status: 'completed' | 'aborted' }
  | { op: 'error'; sessionKey: string; message: string }
  | { op: 'models'; models: PanelChatModel[] }
  | { op: 'pastSessions'; sessions: PanelPastSession[] }
  | {
      op: 'tool';
      sessionKey: string;
      status: 'call' | 'result' | 'progress';
      id?: string;
      name?: string;
      args?: unknown;
      intent?: string;
      error?: string;
      result?: string;
      success?: boolean;
    }
  | { op: 'toolDetail'; sessionKey: string; id: string; name?: string; details: unknown }
  | { op: 'toolInput'; sessionKey: string; id: string; name?: string; partialJson: string };

/** 由主进程注入的实际能力端口 */
export interface PanelChatPorts {
  /** 建/恢复会话，返回会话键与专属工作区根 */
  createThread(input: PanelOpenInput): Promise<{ sessionKey: string; workspaceRoot?: string }>;
  /** 发送用户回合 */
  send(input: PanelSendInput): Promise<void> | void;
  /** 中断当前回合 */
  abort(sessionKey: string): Promise<void> | void;
  /** 列出 IDE 已配置模型 */
  listModels(): Promise<PanelChatModel[]>;
  /** 列出历史会话 */
  listPastSessions(input: { cwds: string[] }): Promise<PanelPastSession[]>;
  /** 读取当前外观主题（可选） */
  getTheme?(): PanelTheme;
}

/** 出站帧发送回调 */
export type PanelOutboundSink = (frame: PanelOutboundFrame) => void;

/** IDE 设置快照中的模型域最小形状（面板目录解析用） */
interface PanelSettingsModelsShape {
  /** 提供商列表 */
  providers?: Array<{ id?: string; displayName?: string }>;
  /** 模型条目列表 */
  entries?: Array<{ id?: string; providerId?: string; displayName?: string; requestName?: string }>;
}

/**
 * 由 IDE 设置快照构建面板模型目录（与 IDE 面板选择器同一数据源）：
 * 条目 id 即发送链可解析的模型条目 id（含平台落库的 ocm- 条目），
 * 展示名为空的脏条目跳过，重复 id 仅保留首条。
 * @param settings settings 域快照（readIdeSettingsFromDisk 返回值）
 * @returns 面板模型列表
 */
export function buildPanelModelsFromSettings(settings: unknown): PanelChatModel[] {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    return [];
  }
  const models = (settings as { models?: PanelSettingsModelsShape }).models;
  const entries = Array.isArray(models?.entries) ? models.entries : [];
  const providers = Array.isArray(models?.providers) ? models.providers : [];
  // info 提供商展示名索引（面板下拉副标题展示来源）
  const providerNames = new Map<string, string>();
  for (const provider of providers) {
    const providerId = typeof provider?.id === 'string' ? provider.id : '';
    if (providerId) {
      providerNames.set(providerId, String(provider?.displayName ?? '').trim());
    }
  }
  const out: PanelChatModel[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const id = typeof entry?.id === 'string' ? entry.id.trim() : '';
    if (!id || seen.has(id)) {
      continue;
    }
    const name = String(entry?.displayName ?? '').trim() || String(entry?.requestName ?? '').trim();
    if (!name) {
      continue;
    }
    seen.add(id);
    out.push({
      id,
      key: id,
      name,
      provider: providerNames.get(String(entry?.providerId ?? '')) ?? '',
    });
  }
  return out;
}

/** 对话桥核心对外接口 */
export interface PanelChatBridgeCore {
  /** 处理一条入站帧（已校验） */
  handleInboundFrame(frame: PanelInboundFrame): Promise<void>;
  /** 处理一条 IDE 线程事件 */
  onChatEvent(payload: unknown): void;
  /** 是否为本次桥接拥有的会话 */
  hasSession(sessionKey: string): boolean;
  /** 推送主题变更到面板 */
  pushTheme(theme: PanelTheme): void;
  /** 释放状态 */
  dispose(): void;
}

/** 读取非空字符串 */
function readNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/** 读取字符串数组（缺省返回 undefined） */
function readStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim().length > 0) {
      out.push(item.trim());
    }
  }
  return out;
}

/** 读取数字数组（缺省返回 undefined） */
function readNumberArray(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const out: number[] = [];
  for (const item of value) {
    if (typeof item === 'number' && Number.isInteger(item)) {
      out.push(item);
    }
  }
  return out;
}

/** 解析标签上下文 */
function readTabContext(value: unknown): PanelTabContext | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.tabId !== 'number' || !Number.isInteger(record.tabId)) {
    return undefined;
  }
  const context: PanelTabContext = { tabId: record.tabId };
  if (typeof record.url === 'string') {
    context.url = record.url;
  }
  if (typeof record.title === 'string') {
    context.title = record.title;
  }
  return context;
}

/** 单张图片 base64 字符上限（约 12MB 原始字节） */
const PANEL_IMAGE_MAX_BASE64_CHARS = 16 * 1024 * 1024;

/**
 * 解析并校验图片附件列表
 * @param value 原始值
 * @returns 合法图片列表；无合法项返回 undefined
 */
function readImages(value: unknown): PanelSendImage[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const out: PanelSendImage[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const data = typeof record.data === 'string' ? record.data : '';
    const mimeType = typeof record.mimeType === 'string' ? record.mimeType : '';
    if (
      data.length === 0 ||
      data.length > PANEL_IMAGE_MAX_BASE64_CHARS ||
      !mimeType.startsWith('image/')
    ) {
      continue;
    }
    out.push({ data, mimeType });
  }
  return out.length > 0 ? out : undefined;
}

/**
 * 校验并解析入站帧
 * @param raw 原始帧
 * @returns 合法入站帧，非法返回 null
 */
export function parsePanelInboundFrame(raw: unknown): PanelInboundFrame | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const op = readNonEmptyString(record.op);
  if (!op) {
    return null;
  }
  switch (op) {
    case 'open': {
      const title = readNonEmptyString(record.title);
      if (!title) {
        return null;
      }
      // info cwd 可缺省：专属工作区由主进程解析，面板无需知晓
      const cwd = readNonEmptyString(record.cwd) ?? '';
      const frame: PanelInboundFrame = { op: 'open', cwd, title };
      const tabIds = readNumberArray(record.tabIds);
      if (tabIds) {
        frame.tabIds = tabIds;
      }
      const resume = readNonEmptyString(record.resume);
      if (resume) {
        frame.resume = resume;
      }
      return frame;
    }
    case 'send': {
      const sessionKey = readNonEmptyString(record.sessionKey);
      const text = typeof record.text === 'string' ? record.text : '';
      if (!sessionKey || text.length === 0) {
        return null;
      }
      const frame: PanelInboundFrame = { op: 'send', sessionKey, text };
      const model = readNonEmptyString(record.model);
      if (model) {
        frame.model = model;
      }
      const images = readImages(record.images);
      if (images) {
        frame.images = images;
      }
      const uploads = readImages(record.uploads);
      if (uploads) {
        frame.uploads = uploads;
      }
      const tabContext = readTabContext(record.tabContext);
      if (tabContext) {
        frame.tabContext = tabContext;
      }
      return frame;
    }
    case 'cancel': {
      const sessionKey = readNonEmptyString(record.sessionKey);
      return sessionKey ? { op: 'cancel', sessionKey } : null;
    }
    case 'models':
      return { op: 'models' };
    case 'pastSessions': {
      // info cwds 可缺省：专属工作区由主进程解析
      const cwds = readStringArray(record.cwds) ?? [];
      return { op: 'pastSessions', cwds };
    }
    default:
      return null;
  }
}

/** 读取 IDE 事件类型 */
function readEventType(payload: Record<string, unknown>): string {
  return typeof payload.type === 'string' ? payload.type : '';
}

/** 读取 IDE 事件线程 id */
function readEventThreadId(payload: Record<string, unknown>): string {
  return typeof payload.threadId === 'string' ? payload.threadId.trim() : '';
}

/** 组装工具步骤出站帧，缺省字段不写入 */
function buildToolFrame(
  record: Record<string, unknown>,
  sessionKey: string,
  status: 'call' | 'result' | 'progress',
): Extract<PanelOutboundFrame, { op: 'tool' }> {
  const frame: Extract<PanelOutboundFrame, { op: 'tool' }> = { op: 'tool', sessionKey, status };
  const id =
    readNonEmptyString(record.toolCallId) ?? readNonEmptyString(record.callId) ?? readNonEmptyString(record.id);
  if (id) {
    frame.id = id;
  }
  const name = readNonEmptyString(record.toolName) ?? readNonEmptyString(record.name);
  if (name) {
    frame.name = name;
  }
  const args = record.args ?? record.input ?? record.arguments;
  if (args !== undefined) {
    frame.args = args;
  }
  const intent = readNonEmptyString(record.intent);
  if (intent) {
    frame.intent = intent;
  }
  const error = readNonEmptyString(record.error);
  if (error) {
    frame.error = error;
  }
  const result = readNonEmptyString(record.result);
  if (result) {
    frame.result = result;
  }
  if (typeof record.success === 'boolean') {
    frame.success = record.success;
  }
  return frame;
}

/**
 * 将一条 IDE 线程事件映射为面板出站帧
 * @param payload IDE 事件
 * @param ownedSessions 归属本桥的会话集合
 * @returns 出站帧或 null（非本次会话/无需转发）
 */
export function mapChatEventToOutbound(
  payload: unknown,
  ownedSessions: ReadonlySet<string>,
): PanelOutboundFrame | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return null;
  }
  const record = payload as Record<string, unknown>;
  const sessionKey = readEventThreadId(record);
  if (!sessionKey || !ownedSessions.has(sessionKey)) {
    return null;
  }
  const text = typeof record.text === 'string' ? record.text : '';
  switch (readEventType(record)) {
    case 'delta':
      return { op: 'delta', sessionKey, text, kind: 'text' };
    case 'thinking_delta':
      return { op: 'delta', sessionKey, text, kind: 'thinking' };
    case 'done': {
      const aborted = record.terminalStatus === 'aborted';
      return { op: 'done', sessionKey, status: aborted ? 'aborted' : 'completed' };
    }
    case 'error': {
      const message = readNonEmptyString(record.message) ?? readNonEmptyString(record.error) ?? '回合失败';
      return { op: 'error', sessionKey, message };
    }
    case 'tool_call':
    case 'toolcall_start':
      return buildToolFrame(record, sessionKey, 'call');
    case 'tool_result':
    case 'toolcall_end':
      return buildToolFrame(record, sessionKey, 'result');
    case 'tool_progress':
      return buildToolFrame(record, sessionKey, 'progress');
    case 'tool_render_details': {
      const id = readNonEmptyString(record.toolCallId) ?? readNonEmptyString(record.id);
      if (!id) {
        return null;
      }
      const frame: Extract<PanelOutboundFrame, { op: 'toolDetail' }> = {
        op: 'toolDetail',
        sessionKey,
        id,
        details: record.details,
      };
      const name = readNonEmptyString(record.name);
      if (name) {
        frame.name = name;
      }
      return frame;
    }
    case 'tool_input_delta': {
      const id = readNonEmptyString(record.toolCallId);
      const partialJson = typeof record.partialJson === 'string' ? record.partialJson : '';
      if (!id || !partialJson) {
        return null;
      }
      const frame: Extract<PanelOutboundFrame, { op: 'toolInput' }> = {
        op: 'toolInput',
        sessionKey,
        id,
        partialJson,
      };
      const name = readNonEmptyString(record.name);
      if (name) {
        frame.name = name;
      }
      return frame;
    }
    default:
      return null;
  }
}

/**
 * 创建对话桥核心
 * @param ports 注入能力
 * @param sink 出站回调
 * @returns 核心实例
 */
export function createPanelChatBridgeCore(
  ports: PanelChatPorts,
  sink: PanelOutboundSink,
): PanelChatBridgeCore {
  const ownedSessions = new Set<string>();
  let disposed = false;

  /** 安全出站（释放后静默） */
  function emit(frame: PanelOutboundFrame): void {
    if (disposed) {
      return;
    }
    sink(frame);
  }

  /** 处理 open */
  async function handleOpen(frame: Extract<PanelInboundFrame, { op: 'open' }>): Promise<void> {
    const input: PanelOpenInput = { cwd: frame.cwd, title: frame.title };
    if (frame.tabIds) {
      input.tabIds = frame.tabIds;
    }
    if (frame.resume) {
      input.resume = frame.resume;
    }
    const created = await ports.createThread(input);
    ownedSessions.add(created.sessionKey);
    const models = await ports.listModels();
    const theme = ports.getTheme?.();
    emit({
      op: 'ready',
      sessionKey: created.sessionKey,
      models,
      ...(created.workspaceRoot ? { workspaceRoot: created.workspaceRoot } : {}),
      ...(theme ? { theme } : {}),
    });
  }

  /** 处理 send */
  async function handleSend(frame: Extract<PanelInboundFrame, { op: 'send' }>): Promise<void> {
    if (!ownedSessions.has(frame.sessionKey)) {
      emit({ op: 'error', sessionKey: frame.sessionKey, message: '会话不存在' });
      return;
    }
    const input: PanelSendInput = { sessionKey: frame.sessionKey, text: frame.text };
    if (frame.images) {
      input.images = frame.images;
    }
    if (frame.uploads) {
      input.uploads = frame.uploads;
    }
    if (frame.tabContext) {
      input.tabContext = frame.tabContext;
    }
    await ports.send(input);
  }

  /** 处理 cancel */
  async function handleCancel(frame: Extract<PanelInboundFrame, { op: 'cancel' }>): Promise<void> {
    if (!ownedSessions.has(frame.sessionKey)) {
      return;
    }
    await ports.abort(frame.sessionKey);
  }

  return {
    async handleInboundFrame(frame: PanelInboundFrame): Promise<void> {
      if (disposed) {
        return;
      }
      switch (frame.op) {
        case 'open':
          await handleOpen(frame);
          return;
        case 'send':
          await handleSend(frame);
          return;
        case 'cancel':
          await handleCancel(frame);
          return;
        case 'models': {
          const models = await ports.listModels();
          emit({ op: 'models', models });
          return;
        }
        case 'pastSessions': {
          const sessions = await ports.listPastSessions({ cwds: frame.cwds });
          emit({ op: 'pastSessions', sessions });
          return;
        }
      }
    },
    onChatEvent(payload: unknown): void {
      const frame = mapChatEventToOutbound(payload, ownedSessions);
      if (frame) {
        emit(frame);
      }
    },
    hasSession(sessionKey: string): boolean {
      return ownedSessions.has(sessionKey);
    },
    pushTheme(theme: PanelTheme): void {
      emit({ op: 'theme', ...theme });
    },
    dispose(): void {
      disposed = true;
      ownedSessions.clear();
    },
  };
}
