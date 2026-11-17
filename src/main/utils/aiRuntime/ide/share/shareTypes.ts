/**
 * 会话分享密封包类型
 *
 * 口径：
 * - 快照只保留可分享语义字段，字段类型由结构决定；
 * - 脱敏按字段类型分别处理，导入时对载荷做严格校验。
 */

/** 分享字段类型 */
export type ShareFieldKind = 'text' | 'path' | 'url' | 'secret' | 'hostname' | 'username';

/** 分享上下文 */
export interface ShareContext {
  /** 工作目录（路径） */
  cwd?: string;
  /** 主机名 */
  hostname?: string;
  /** 用户名 */
  username?: string;
  /** 相关 URL 列表 */
  urls?: string[];
}

/** 消息角色 */
export type ShareMessageRole = 'user' | 'assistant' | 'system' | 'tool';

/** 分享消息 */
export interface ShareMessage {
  /** 角色 */
  role: ShareMessageRole;
  /** 正文（自由文本） */
  content: string;
  /** 时间戳（毫秒） */
  at?: number;
  /** 工具名 */
  toolName?: string;
  /** 工具参数（按键类型脱敏） */
  toolArguments?: Record<string, unknown>;
  /** 工具结果（自由文本） */
  toolResult?: string;
  /** 模型回放明文载荷（opaque，分享时丢弃） */
  providerPayload?: unknown;
  /** 扩展细节载荷（opaque，分享时丢弃） */
  details?: unknown;
  /** 扩展数据载荷（opaque，分享时丢弃） */
  data?: unknown;
}

/** 可分享快照 */
export interface ShareSnapshot {
  /** 固定标识 */
  schema: 'yuna-session-share';
  /** 载荷结构版本 */
  schemaVersion: number;
  /** 标题 */
  title: string;
  /** 创建时间（毫秒） */
  createdAt: number;
  /** 上下文 */
  context: ShareContext;
  /** 消息列表 */
  messages: ShareMessage[];
  /** 未类型化载荷（opaque，分享时丢弃） */
  opaque?: Record<string, unknown>;
}

/** 脱敏统计 */
export interface ShareRedactionCounts {
  /** 路径命中数 */
  paths: number;
  /** URL 命中数 */
  urls: number;
  /** 密钥命中数 */
  secrets: number;
  /** 主机名命中数 */
  hostnames: number;
  /** 用户名命中数 */
  usernames: number;
}

/** 脱敏结论 */
export interface ShareRedactionResult {
  /** 脱敏后的快照 */
  snapshot: ShareSnapshot;
  /** 命中统计 */
  counts: ShareRedactionCounts;
}

/** 密封选项 */
export interface ShareSealOptions {
  /** 最大载荷字节数 */
  maxPayloadBytes?: number;
  /** 加密口令（提供时使用 AES-GCM 加密） */
  passphrase?: string;
}

/** 导入选项 */
export interface ShareOpenOptions {
  /** 最大载荷字节数 */
  maxPayloadBytes?: number;
  /** 解密口令（加密包必填） */
  passphrase?: string;
}

/** 密封结论 */
export interface ShareSealResult {
  /** 密封包文本 */
  text: string;
  /** 载荷字节数 */
  payloadBytes: number;
  /** 载荷校验值 */
  checksum: string;
  /** 是否 AES-GCM 加密 */
  encrypted: boolean;
}

/** 导入结论 */
export interface ShareOpenResult {
  /** 解析后的快照 */
  snapshot: ShareSnapshot;
  /** 载荷字节数 */
  payloadBytes: number;
  /** 载荷校验值 */
  checksum: string;
  /** 包格式版本 */
  formatVersion: number;
  /** 是否 AES-GCM 加密 */
  encrypted: boolean;
}

/** 创建分享包选项 */
export interface CreateSharePackageOptions {
  /** 是否执行类型化脱敏（默认开启） */
  redact?: boolean;
  /** 最大载荷字节数 */
  maxPayloadBytes?: number;
  /** 加密口令（提供时使用 AES-GCM 加密） */
  passphrase?: string;
}

/** 创建分享包结论 */
export interface CreateSharePackageResult extends ShareSealResult {
  /** 脱敏后的快照 */
  snapshot: ShareSnapshot;
  /** 脱敏统计 */
  counts: ShareRedactionCounts;
}
