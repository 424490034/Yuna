/**
 * channelTurnRunnerTypes — 渠道线程单轮执行器类型定义
 *
 * 集中声明执行依赖、入参与结果，避免主文件膨胀。
 */

import type { ChannelAdapter, ChannelConfig, InboundMessage } from './types';
import type { IdeChatRpcResp } from '../ideAsync/chatRpc';
import type {
  BotChannelPolicy,
  BotRuntimeProfile,
} from '../../../aiRuntime/ide/chat/botRuntimeCore';
import type { HeadlessToolGate } from '../../../aiRuntime/core/types';
import type { HeadlessTurnPolicy } from '../ideAsync/headlessTurnPolicy';
import type { ResolveChannelThreadInput } from './threads/ChannelThreadService';
import type { ChannelThreadBinding } from './threads/channelThreadCore';
import type { ChannelTurnBridgeResult } from './ChannelTurnEventBridge';

/** 桥接句柄（便于单测注入） */
export interface ChannelTurnBridgeHandle {
  /** 结算 Promise */
  completion: Promise<ChannelTurnBridgeResult>;
  /** 派发失败时收敛 */
  fail: (message?: string) => void;
}

/** 桥接构造入参 */
export interface ChannelTurnBridgeOptions {
  /** 线程 id */
  threadId: string;
  /** 渠道窗口 id */
  yunaWinId: string;
  /** 外部会话 id */
  externalChatId: string;
  /** 渠道适配器 */
  adapter: ChannelAdapter;
  /** 超时毫秒 */
  timeoutMs: number;
}

/** 附件摄取结果（Phase 2b 契约：引用分片或文本降级） */
export interface ChannelAttachmentIngestResult {
  /** 文本降级内容 */
  text?: string;
  /** 结构化附件引用分片 */
  parts?: unknown[];
}

/** 附件摄取函数 */
export type ChannelAttachmentIngestor = (
  message: InboundMessage,
) => Promise<ChannelAttachmentIngestResult | null>;

/** 执行依赖（可注入便于单测） */
export interface ChannelTurnRunnerDeps {
  /** 解析 bot 运行时档案 */
  resolveProfile: (
    config: ChannelConfig,
  ) => Promise<{ profile: BotRuntimeProfile }>;
  /** 解析或创建线程绑定 */
  resolveThread: (
    input: ResolveChannelThreadInput,
  ) => Promise<ChannelThreadBinding>;
  /** 无窗口聊天 RPC 分发 */
  runChatRpcAction: (
    action: string,
    args: unknown[],
    yunaWinId: string,
  ) => Promise<IdeChatRpcResp>;
  /** 写入线程无头策略 */
  setHeadlessTurnPolicy: (
    threadId: string,
    policy: HeadlessTurnPolicy,
  ) => Promise<void> | void;
  /** 清理线程无头策略 */
  clearHeadlessTurnPolicy: (threadId: string) => Promise<void> | void;
  /** 标记外部宿主线程（无客户端 prompt 时后台结果暂存到下一轮） */
  markExternalHostThread: (threadId: string) => Promise<void> | void;
  /** 构建无头工具门 */
  createHeadlessGate: (
    policy: BotChannelPolicy | null,
    workspaceRoots: readonly string[],
  ) => Promise<HeadlessToolGate>;
  /** 读取绑定 Agent 的系统提示 */
  loadAgentSystemPrompt: (agentId: string) => Promise<string>;
  /** 创建事件桥 */
  createBridge: (options: ChannelTurnBridgeOptions) => ChannelTurnBridgeHandle;
  /** 附件摄取（缺省读取 Phase 2b 引用，仍无则文本降级） */
  ingestAttachments?: ChannelAttachmentIngestor;
  /** 失败兜底发送 */
  sendFallback: (
    adapter: ChannelAdapter,
    chatId: string,
    text: string,
  ) => Promise<void>;
  /** 单轮超时毫秒 */
  timeoutMs?: number;
  /**
   * 入口收口：把本轮入站消息投放为 Super-agent Trigger。
   * 只做旁路记账，返回值与异常均不影响本轮对话继续。
   */
  recordSuperAgentTrigger?: (message: InboundMessage, accountId: string) => void;
}

/** 单轮执行入参 */
export interface ChannelTurnRunInput {
  /** 入站消息 */
  message: InboundMessage;
  /** 渠道配置 */
  config: ChannelConfig;
  /** 渠道适配器 */
  adapter: ChannelAdapter;
}

/** 执行结果 */
export interface ChannelTurnRunResult {
  /** 是否成功 */
  ok: boolean;
  /** 结束原因 */
  reason: 'completed' | 'failed' | 'rejected' | 'empty';
  /** 线程 id */
  threadId?: string;
}
