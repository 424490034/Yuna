/**
 * anthropicThreadKeyCore — message-threads 会话链键构造
 *
 * 同一条会话线程会同时承载主轮、子代理与判官模型调用；三者共用会话 id 时
 * 必须按角色、provider 与 model 再分桶，否则线程锚点会互相覆盖。
 */

/** 会话链键入参 */
export interface AnthropicThreadKeyInput {
  /** 会话亲和标识（线程 id） */
  sessionAffinityId?: string;
  /** 角色命名空间（缺省主轮） */
  role?: string;
  /** provider 键 */
  providerKey?: string;
  /** 模型引用 */
  modelRef?: string;
}

/** 归一角色命名空间（空值回落主轮） */
export function normalizeAnthropicThreadRole(role?: string): string {
  const trimmed = role?.trim();
  return trimmed ? trimmed : 'main';
}

/**
 * 构造线程链存储键：`角色:会话|provider|model`。
 * @param input 会话、角色与 provider/model 维度
 * @returns 存储键（缺少会话 id 时返回 undefined）
 */
export function buildAnthropicThreadKey(input: AnthropicThreadKeyInput): string | undefined {
  const session = input.sessionAffinityId?.trim();
  if (!session) {
    return undefined;
  }
  const role = normalizeAnthropicThreadRole(input.role);
  const provider = input.providerKey?.trim() || 'unknown-provider';
  const model = input.modelRef?.trim() || 'unknown-model';
  return `${role}:${session}|${provider}|${model}`;
}
