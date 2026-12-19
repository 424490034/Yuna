// info IDE 工具 worker JSONL RPC 协议（主进程与 Bun worker 共用，纯 TS 无外部依赖）
// info 帧格式：每行一个 JSON 对象（转义行/段分隔符保证值内无裸换行），\n 分隔，容忍 \r\n
// info 差异点：init 帧并入 worker 启动即发的 ready 帧

import type { BrowserInvocationPreferences } from '../../../../../shared/ide/capabilitySettings';
import { stringifyJsonLine } from '../../utils/jsonLineCore';

/** IDE 工具白名单（文件套件 + 内核 LSP + 扩展 ast_grep/bash/eval/think/debug，与工具引擎白名单保持一致） */
export const IDE_TOOL_NAMES = [
  'read',
  'write',
  'edit',
  'grep',
  'glob',
  'ast_grep',
  'ast_edit',
  'bash',
  'eval',
  'lsp',
  'think',
  'debug',
] as const;

/**
 * 能力工具白名单（按设置条件注册，常驻文件套件之外）
 * - browser：外置浏览器引擎（独立 Chromium 实例）
 */
export const IDE_CAPABILITY_TOOL_NAMES = ['browser'] as const;

export type IdeFileToolName = (typeof IDE_TOOL_NAMES)[number];

export type IdeCapabilityToolName = (typeof IDE_CAPABILITY_TOOL_NAMES)[number];

export type IdeToolName = IdeFileToolName | IdeCapabilityToolName;

/** 外置浏览器登录态策略（与 capabilities.externalBrowserMode 同域） */
export type IdeExternalBrowserMode = 'auto' | 'dedicated';

/** RPC 错误码；recoverable=true 表示重启/重试/降级 legacy 可能成功，false 表示工具级真实失败 */
export type IdeToolRpcErrorCode =
  | 'NOT_READY' // worker 未就绪（ready 帧未到）
  | 'TIMEOUT' // 请求超时
  | 'CANCELLED' // 请求已被中止
  | 'CRASHED' // worker 进程退出
  | 'PROTOCOL' // 协议异常（损坏帧/未知帧）
  | 'UNKNOWN_TOOL' // 工具名不在白名单
  | 'TOOL_ERROR'; // 工具执行抛错（对模型即真实结果）

// info 主进程 → worker：单工具调用
export type IdeToolCallFrame = {
  op: 'call';
  id: number;
  sessionKey: string;
  cwd: string;
  model?: string;
  tool: IdeToolName;
  params: unknown;
  timeoutMs?: number;
  /** 旧版外置浏览器登录态策略（兼容旧帧） */
  browserMode?: IdeExternalBrowserMode;
  /** 本次调用的实时浏览器偏好快照 */
  browserPreferences?: BrowserInvocationPreferences;
  /** 本次调用强制跳过外置与 CUA，直接走内置浏览器 */
  forceBuiltinBrowser?: boolean;
};

// info 主进程 → worker：取工具动态描述（edit 按模型分档）
/** snapcompact 归档输入消息（仅需角色与文本，结构化历史由调用方扁平化） */
export interface IdeSnapcompactMessage {
  /** 消息角色 */
  role: 'user' | 'assistant';
  /** 消息文本 */
  content: string;
}

/** snapcompact 文件操作集合（用于摘要 FILES 段） */
export interface IdeSnapcompactFileOps {
  /** 读取过的文件 */
  read: string[];
  /** 写入过的文件 */
  written: string[];
  /** 编辑过的文件 */
  edited: string[];
}

/** snapcompact 文本或图片内容块 */
export type IdeSnapcompactBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string; detail?: string };

/** 主进程 → worker：运行一次本地位图帧归档压缩 */
export type IdeSnapcompactFrame = {
  op: 'snapcompact';
  id: number;
  /** 待归档历史消息 */
  messages: IdeSnapcompactMessage[];
  /** 保留区首条消息 id（协议占位） */
  firstKeptEntryId: string;
  /** 压缩前 token 估算 */
  tokensBefore: number;
  /** 上一次文本摘要（无历史归档时提供连续性） */
  previousSummary?: string;
  /** 上一次归档保留载荷（帧累积） */
  previousPreserveData?: Record<string, unknown>;
  /** 文件操作集合 */
  fileOps: IdeSnapcompactFileOps;
  /** 读取模型形状选择信息 */
  model?: { id?: string; api?: string };
  /** 归档帧上限 */
  maxFrames?: number;
};

/** worker → 主进程：snapcompact 归档结果 */
export interface IdeSnapcompactResult {
  /** 摘要文本（含续跑引导与 FILES 段） */
  summary: string;
  /** 归档保留载荷（下次压缩继续累积） */
  preserveData: Record<string, unknown>;
  /** 重建后的有序内容块（旧文本 + 图片中段 + 新文本） */
  blocks: IdeSnapcompactBlock[];
  /** 无图像输入读取方的文本视图内容块（帧以归档文本替代） */
  textBlocks: IdeSnapcompactBlock[];
  /** 无图像输入读取方的视图摘要（模板重渲染；缺省表示未生成文本视图） */
  textSummary?: string;
  /** 估算图片 token 总量（用于上下文预算） */
  estimatedImageTokens: number;
}

export type IdeToolDescribeFrame = {
  op: 'describe';
  id: number;
  model?: string;
  tool: IdeToolName;
};

// info 主进程 → worker：会话结束清理（EditStore/快照释放）
export type IdeToolDisposeFrame = { op: 'dispose'; id: number; sessionKey: string };

// info 主进程 → worker：回合结束冻结（停止外部浏览器标签页的动画占用）
export type IdeToolFreezeFrame = { op: 'freeze'; id: number; sessionKey: string };

// info 主进程 → worker：中止进行中的调用（无应答帧，尽力而为）
export type IdeToolCancelFrame = {
  op: 'cancel';
  targetId: number;
  /** 中断后台化：true 时运行中工具转后台继续，不按取消终止 */
  detachTools?: boolean;
};

// info 主进程 → worker：存活探测
export type IdeToolPingFrame = { op: 'ping'; id: number };

/** 主进程 → worker：确保 Yuna Browser Relay 已启动并返回连接状态 */
export type IdeBrowserRelayEnsureFrame = { op: 'browser-relay-ensure'; id: number };

/** 预览决议动作：apply=应用暂存修改 / discard=丢弃暂存修改 */
export type IdeToolResolveAction = 'apply' | 'discard';

/** 主进程 → worker：应用/丢弃 ast_edit 等工具暂存的预览 */
export type IdeToolResolvePendingFrame = {
  op: 'resolve-pending';
  id: number;
  sessionKey: string;
  cwd: string;
  action: IdeToolResolveAction;
  reason: string;
};

/** LSP 管理操作类型（内核 LSP 生命周期管理） */
export type IdeLspManageOp = 'warmup' | 'status' | 'reload' | 'shutdown';

/** 主进程 → worker：内核 LSP 管理操作（预热/状态/重载/关停） */
export type IdeLspManageFrame = {
  op: 'lsp-manage';
  id: number;
  /** 管理操作 */
  manageOp: IdeLspManageOp;
  /** 工作区根（warmup 必需，其余可省） */
  cwd?: string;
};

/** LSP 事件类型（worker → 主进程异步上报） */
export type IdeLspEventType = 'deferred-diagnostics' | 'startup';

/** worker → 主进程：内核 LSP 事件（延迟诊断回推 / 启动上报） */
export type IdeLspEventFrame = {
  type: 'lsp-event';
  /** 事件类型 */
  event: IdeLspEventType;
  /** 事件载荷（deferred-diagnostics 为文件诊断结果；startup 为服务器状态列表） */
  payload: unknown;
};

/** 后台作业结果快照（worker 侧结算帧载荷，只带展示与路由必需字段） */
export interface IdeAsyncResultJob {
  /** 作业 id */
  id: string;
  /** 作业类型（eval 等） */
  type: string;
  /** 结算状态 */
  status: string;
  /** 开始时间（毫秒时间戳） */
  startTime?: number;
  /** 作业标签（代码首行摘要等） */
  label?: string;
}

/** worker → 主进程：后台作业结果（按 sessionKey 路由到会话消息流） */
export type IdeAsyncResultFrame = {
  type: 'async-result';
  /** 会话键（主轮即 threadId） */
  sessionKey: string;
  /** 作业快照 */
  job: IdeAsyncResultJob;
  /** 结果正文 */
  text: string;
};

/** 能力工具反向主机目标：内置浏览器 / CUA 官方工具 / 首选浏览器恢复 */
export type IdeCapabilityHostTarget = 'builtin' | 'cua' | 'restore';

/** worker → 主进程：能力工具反向主机动作请求（不关联 RPC id，按 invokeId 收口） */
export type IdeCapabilityHostInvokeFrame = {
  type: 'host-invoke';
  /** 帧序号（观测与诊断；反向请求按 invokeId 收口） */
  id: number;
  /** 本次反向调用唯一键 */
  invokeId: string;
  /** 能力会话键（主轮即线程键，用于定位登记上下文） */
  sessionKey: string;
  /** 主机执行目标 */
  target: IdeCapabilityHostTarget;
  /** 目标执行载荷 */
  request: unknown;
  /** 单次浏览器偏好快照（可省） */
  preferences?: BrowserInvocationPreferences;
};

/** 反向主机动作应答：主进程 → worker，按 invokeId 收口 */
export type IdeCapabilityHostInvokeResultFrame = {
  type: 'host-invoke-result';
  /** 本次反向调用唯一键 */
  invokeId: string;
  /** true=业务结果 / false=执行失败 */
  ok: boolean;
  /** 成功载荷 */
  result?: unknown;
  /** 失败原因 */
  error?: string;
};

/** worker → 主进程：内核 LSP 管理操作应答（与 lsp-manage/lsp-sync/lsp-save 帧按 id 关联） */
export type IdeLspManageResultFrame = {
  type: 'lsp-manage-result';
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
};

/** 主进程 → worker：落盘后 LSP 直写同步（全文直写 + 格式化（可选）+ 诊断采集） */
export type IdeLspSyncFrame = {
  op: 'lsp-sync';
  id: number;
  /** 工作区根 */
  cwd: string;
  /** 文件绝对路径 */
  absPath: string;
  /** 落盘后的全文内容 */
  content: string;
  /** 会话键（延迟诊断回推时按线程路由） */
  sessionKey: string;
  /** 写入类型（write=整文件写 / edit=局部编辑；决定诊断开关档位） */
  kind: 'write' | 'edit';
  /** true=本次强制采集诊断（单写或轮末 flush）；false=仅直写同步（批量写延迟采集） */
  flush: boolean;
};

/** 主进程 → worker：格式化重写后的保存通知（didSave） */
export type IdeLspSaveFrame = {
  op: 'lsp-save';
  id: number;
  /** 工作区根 */
  cwd: string;
  /** 文件绝对路径 */
  absPath: string;
};

export type IdeToolMainToWorkerFrame =
  | IdeToolCallFrame
  | IdeToolDescribeFrame
  | IdeToolDisposeFrame
  | IdeToolFreezeFrame
  | IdeToolCancelFrame
  | IdeToolPingFrame
  | IdeBrowserRelayEnsureFrame
  | IdeToolResolvePendingFrame
  | IdeLspManageFrame
  | IdeLspSyncFrame
  | IdeLspSaveFrame
  | IdeSnapcompactFrame
  | IdeToolMainToWorkerResultFrame;

// info worker → 主进程：启动握手（版本 + 工具清单）
export type IdeToolReadyFrame = {
  type: 'ready';
  ideToolVersion: string;
  tools: readonly string[];
};

// info worker → 主进程：请求成功应答
export type IdeToolOkFrame = { type: 'ok'; id: number; result: unknown };

// info worker → 主进程：流式增量（grep 计数 / edit diff 预览等）
export type IdeToolUpdateFrame = { type: 'update'; id: number; partial: unknown };

// info worker → 主进程：请求失败应答
export type IdeToolErrorFrame = {
  type: 'error';
  id: number;
  code: IdeToolRpcErrorCode;
  message: string;
  recoverable: boolean;
};

// info worker → 主进程：诊断日志
export type IdeToolLogFrame = {
  type: 'log';
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
};

export type IdeToolWorkerToMainFrame =
  | IdeToolReadyFrame
  | IdeToolOkFrame
  | IdeToolUpdateFrame
  | IdeToolErrorFrame
  | IdeToolLogFrame
  | IdeLspEventFrame
  | IdeLspManageResultFrame
  | IdeAsyncResultFrame
  | IdeCapabilityHostInvokeFrame
  | IdeCapabilityHostInvokeResultFrame;

/** 主进程 → worker 的反向应答帧（与常规 RPC 帧的 op 判别不同，按 type 收口） */
export type IdeToolMainToWorkerResultFrame = IdeCapabilityHostInvokeResultFrame;

/** worker → 主进程合法帧类型白名单（未知类型仅观测忽略，不崩溃） */
const WORKER_TO_MAIN_FRAME_TYPES: readonly string[] = [
  'ready',
  'ok',
  'update',
  'error',
  'log',
  'lsp-event',
  'lsp-manage-result',
  'async-result',
  'host-invoke',
];

/** 安全读取帧 type（非对象/缺 type/非字符串返回 null，永不抛错） */
export function readFrameType(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const type = (value as Record<string, unknown>).type;
  return typeof type === 'string' ? type : null;
}

/** 判定帧 type 是否属于已定义白名单（用于区分未知类型与畸形已知类型） */
export function isKnownWorkerToMainFrameType(value: unknown): boolean {
  return typeof value === 'string' && WORKER_TO_MAIN_FRAME_TYPES.includes(value);
}

/** LSP 管理操作白名单 */
const LSP_MANAGE_OPS: readonly string[] = ['warmup', 'status', 'reload', 'shutdown'];

/** LSP 事件类型白名单 */
const LSP_EVENT_TYPES: readonly string[] = ['deferred-diagnostics', 'startup'];

/** 判定值是否为合法 LSP 管理操作 */
export function isLspManageOp(value: unknown): value is IdeLspManageOp {
  return typeof value === 'string' && LSP_MANAGE_OPS.includes(value);
}

/** 判定值是否为合法 LSP 事件类型 */
export function isLspEventType(value: unknown): value is IdeLspEventType {
  return typeof value === 'string' && LSP_EVENT_TYPES.includes(value);
}

/** 判定值是否为 IDE 白名单工具名 */
export function isIdeToolName(value: unknown): value is IdeToolName {
  return (
    typeof value === 'string' &&
    (IDE_TOOL_NAMES as readonly string[]).includes(value)
  );
}

/** 判定值是否为能力工具名（browser） */
export function isIdeCapabilityToolName(value: unknown): value is IdeCapabilityToolName {
  return (
    typeof value === 'string' &&
    (IDE_CAPABILITY_TOOL_NAMES as readonly string[]).includes(value)
  );
}

/** 判定解析结果是否为合法 worker → 主进程帧（按 type 判别，字段最小校验） */
export function isWorkerToMainFrame(
  value: unknown,
): value is IdeToolWorkerToMainFrame {
  if (typeof value !== 'object' || value === null) return false;
  const frame = value as Record<string, unknown>;
  switch (frame.type) {
    case 'ready':
      return typeof frame.ideToolVersion === 'string' && Array.isArray(frame.tools);
    case 'ok':
    case 'update':
      return typeof frame.id === 'number';
    case 'error':
      return (
        typeof frame.id === 'number' &&
        typeof frame.code === 'string' &&
        typeof frame.message === 'string'
      );
    case 'log':
      return typeof frame.message === 'string';
    case 'lsp-event':
      return (
        typeof frame.event === 'string' &&
        LSP_EVENT_TYPES.includes(frame.event) &&
        'payload' in frame
      );
    case 'lsp-manage-result':
      return typeof frame.id === 'number' && typeof frame.ok === 'boolean';
    case 'async-result': {
      if (typeof frame.sessionKey !== 'string' || typeof frame.text !== 'string') {
        return false;
      }
      const job = frame.job;
      if (typeof job !== 'object' || job === null) {
        return false;
      }
      const jobRecord = job as Record<string, unknown>;
      if (
        typeof jobRecord.id !== 'string' ||
        typeof jobRecord.type !== 'string' ||
        typeof jobRecord.status !== 'string'
      ) {
        return false;
      }
      if (jobRecord.startTime !== undefined && typeof jobRecord.startTime !== 'number') {
        return false;
      }
      if (jobRecord.label !== undefined && typeof jobRecord.label !== 'string') {
        return false;
      }
      return true;
    }
    case 'host-invoke': {
      if (
        typeof frame.id !== 'number' ||
        typeof frame.invokeId !== 'string' ||
        typeof frame.sessionKey !== 'string' ||
        (frame.target !== 'builtin' && frame.target !== 'cua' && frame.target !== 'restore') ||
        !('request' in frame)
      ) {
        return false;
      }
      // info 偏好快照必须完整，避免半截形状被目标侧误读为默认策略
      if (frame.preferences === undefined) return true;
      const preferences = frame.preferences as Record<string, unknown>;
      return (
        (preferences.relayBrowser === 'auto' ||
          ['chrome', 'chromium', 'edge', 'brave', 'helium'].includes(
            preferences.relayBrowser as string,
          )) &&
        typeof preferences.useDedicatedProfile === 'boolean'
      );
    }
    case 'host-invoke-result':
      return (
        typeof frame.invokeId === 'string' &&
        typeof frame.ok === 'boolean' &&
        (frame.ok ? true : typeof frame.error === 'string')
      );
    default:
      return false;
  }
}

/** 判定解析结果是否为合法主进程 → worker 帧（按 op 判别，字段最小校验） */
export function isMainToWorkerFrame(
  value: unknown,
): value is IdeToolMainToWorkerFrame {
  if (typeof value !== 'object' || value === null) return false;
  const frame = value as Record<string, unknown>;
  // info 反向应答与常规 RPC 帧不同，按 type 收口
  if (frame.type === 'host-invoke-result') {
    return (
      typeof frame.invokeId === 'string' &&
      typeof frame.ok === 'boolean' &&
      (frame.ok ? true : typeof frame.error === 'string')
    );
  }
  switch (frame.op) {
    case 'call':
      return (
        typeof frame.id === 'number' &&
        typeof frame.sessionKey === 'string' &&
        typeof frame.cwd === 'string' &&
        (isIdeToolName(frame.tool) || isIdeCapabilityToolName(frame.tool))
      );
    case 'describe':
      // info describe 同时覆盖常驻文件套件与能力工具（能力工具描述与参数 schema 由能力处理器提供）
      return (
        typeof frame.id === 'number' &&
        (isIdeToolName(frame.tool) || isIdeCapabilityToolName(frame.tool))
      );
    case 'snapcompact':
      return (
        typeof frame.id === 'number' &&
        Array.isArray(frame.messages) &&
        typeof frame.firstKeptEntryId === 'string' &&
        typeof frame.tokensBefore === 'number' &&
        typeof frame.fileOps === 'object' &&
        frame.fileOps !== null
      );
    case 'dispose':
      return (
        typeof frame.id === 'number' && typeof frame.sessionKey === 'string'
      );
    case 'freeze':
      return (
        typeof frame.id === 'number' && typeof frame.sessionKey === 'string'
      );
    case 'cancel':
      return typeof frame.targetId === 'number';
    case 'ping':
      return typeof frame.id === 'number';
    case 'browser-relay-ensure':
      return typeof frame.id === 'number';
    case 'resolve-pending':
      return (
        typeof frame.id === 'number' &&
        typeof frame.sessionKey === 'string' &&
        typeof frame.cwd === 'string' &&
        (frame.action === 'apply' || frame.action === 'discard') &&
        typeof frame.reason === 'string'
      );
    case 'lsp-manage':
      return typeof frame.id === 'number' && isLspManageOp(frame.manageOp);
    case 'lsp-sync':
      return (
        typeof frame.id === 'number' &&
        typeof frame.cwd === 'string' &&
        typeof frame.absPath === 'string' &&
        typeof frame.content === 'string' &&
        typeof frame.sessionKey === 'string' &&
        (frame.kind === 'write' || frame.kind === 'edit') &&
        typeof frame.flush === 'boolean'
      );
    case 'lsp-save':
      return (
        typeof frame.id === 'number' &&
        typeof frame.cwd === 'string' &&
        typeof frame.absPath === 'string'
      );
    default:
      return false;
  }
}

/** 单帧字符数上限（防异常数据撑爆缓冲；grep 万级命中 / MB 级读取远低于此） */
export const IDE_TOOL_MAX_FRAME_CHARS = 64 * 1024 * 1024;

/** 序列化一帧为 JSONL 行（含结尾换行；转义行/段分隔符）；超上限抛错（fail-loud） */
export function encodeOmpFrame(frame: object): string {
  const line = stringifyJsonLine(frame);
  if (line.length > IDE_TOOL_MAX_FRAME_CHARS) {
    throw new Error(`IDE RPC 帧超限: ${line.length} > ${IDE_TOOL_MAX_FRAME_CHARS}`);
  }
  return `${line}\n`;
}

/** JSONL 帧解析器：处理粘包/半包，损坏行跳过并回调（不中断后续解析） */
export class IdeToolJsonlParser<T> {
  /** 行缓冲残片 */
  private buffer = '';

  constructor(
    private readonly onCorrupt?: (reason: string, line: string) => void,
  ) {}

  /** 推送一段文本，返回其中完整帧列表 */
  push(chunk: string): T[] {
    this.buffer += chunk;
    // info 无换行的残片超过上限视为异常数据，清空防内存膨胀
    if (
      !this.buffer.includes('\n') &&
      this.buffer.length > IDE_TOOL_MAX_FRAME_CHARS
    ) {
      this.onCorrupt?.('帧超过大小上限', '');
      this.buffer = '';
      return [];
    }
    const frames: T[] = [];
    let cursor = 0;
    // info 逐行消费缓冲，直到找不到更多换行
    for (
      let newlineIndex = this.buffer.indexOf('\n', cursor);
      newlineIndex !== -1;
      newlineIndex = this.buffer.indexOf('\n', cursor)
    ) {
      const rawLine = this.buffer.slice(cursor, newlineIndex);
      cursor = newlineIndex + 1;
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      if (line.trim() === '') continue;
      try {
        const parsed: unknown = JSON.parse(line);
        if (typeof parsed !== 'object' || parsed === null)
          throw new Error('帧不是对象');
        frames.push(parsed as T);
      } catch (error) {
        this.onCorrupt?.(
          error instanceof Error ? error.message : String(error),
          line,
        );
      }
    }
    this.buffer = this.buffer.slice(cursor);
    return frames;
  }

  /** 清空残留残片（按损坏处理），返回残留中的完整帧（恒为空，语义占位便于调用侧统一收口） */
  flush(): T[] {
    if (this.buffer.trim() !== '') {
      this.onCorrupt?.('流结束仍有未完成帧', this.buffer);
    }
    this.buffer = '';
    return [];
  }
}
