/**
 * anthropicThreadTypes — Anthropic message-threads 状态类型
 *
 * 线程状态由本仓在 SDK 外维护：每个会话一条链，记录可续锚点（响应 id、
 * 服务端已持有的消息序列、固定字段指纹、写入时间）与失效计数。
 */

/** 线上消息内容块（Anthropic wire 形态） */
export interface AnthropicThreadContentBlock {
  type: string;
  [key: string]: unknown;
}

/** 线上消息（Anthropic wire 形态） */
export interface AnthropicThreadMessage {
  role: string;
  content: string | AnthropicThreadContentBlock[];
  [key: string]: unknown;
}

/** 线程固定字段指纹（任一变化即新建线程） */
export interface AnthropicThreadFingerprint {
  model?: unknown;
  system?: unknown;
  tools?: unknown;
  tool_choice?: unknown;
  thinking?: unknown;
  output_config?: unknown;
  context_management?: unknown;
  fallbacks: boolean;
  betas: string;
}

/** 可续锚点：服务端持有 messages 后产出的该响应 */
export interface AnthropicThreadAnchor {
  /** 响应 id（继续请求作为 previous_message_id） */
  messageId: string;
  /** 服务端已持有的会话：请求消息 + 该响应消息 */
  messages: AnthropicThreadMessage[];
  /** 固定字段指纹 */
  fingerprint: AnthropicThreadFingerprint;
  /** 响应写入时间（毫秒时间戳） */
  storedAt: number;
}

/** 单会话线程链 */
export interface AnthropicThreadChain {
  /** 下一请求可续的锚点（被一次继续消费后移除） */
  anchor?: AnthropicThreadAnchor;
  /** 连续被拒的继续请求次数（成功清零，达上限禁用） */
  refusedContinues: number;
  /** 该会话不再使用线程（服务端拒绝线程语义） */
  disabled: boolean;
}

/** 线程化后的请求 */
export interface AnthropicThreadRequest {
  /** create=全量上传建线程；continue=仅发追加消息 */
  kind: 'create' | 'continue';
  /** 线上请求体（已含 thread 字段） */
  body: Record<string, unknown>;
}

/** 被拒后处置：replay=按 create 全量重放；unthreaded=去掉 thread 重发 */
export type AnthropicThreadRecovery = 'replay' | 'unthreaded';

/** 服务端已存储的响应（下一请求历史形态） */
export interface AnthropicStoredMessage {
  /** 响应 id */
  messageId: string;
  /** 响应消息（与客户端下一轮历史序列化一致） */
  message: AnthropicThreadMessage;
}

/** 单次请求的线程规划状态 */
export interface AnthropicThreadTurnState {
  /** 所属会话链（引用，就地推进） */
  chain: AnthropicThreadChain;
  /** 本次已认领的锚点（继续成功后消费掉） */
  claimed?: AnthropicThreadAnchor;
  /** 本次强制走 create（继续被拒后的全量重放） */
  forceCreate: boolean;
  /** 本次不再使用线程 */
  unthreaded: boolean;
  /** 是否在继续请求中重发 system/tools（订阅流量兼容；缺省不重发） */
  resendSystemAndTools: boolean;
  /** 是否允许失效重建（关闭时直接去线程化重发） */
  rebuildOnInvalid: boolean;
  /** 已规划请求（重试时复用同一请求） */
  planned?: {
    body: Record<string, unknown>;
    betaHeader: string;
    fingerprint: AnthropicThreadFingerprint;
    request: AnthropicThreadRequest;
  };
}

/** 线程链持久化端口（实现可落盘或内存） */
export interface AnthropicThreadChainStore {
  /** 读取会话链（缺失/损坏返回 undefined） */
  read(key: string): AnthropicThreadChain | undefined;
  /** 写入会话链 */
  write(key: string, chain: AnthropicThreadChain): void;
}
