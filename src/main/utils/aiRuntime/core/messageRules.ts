// info messageRules - 消息序列规则校验与自动修复
// info 很多 provider（如 Anthropic、Google）对消息序列有严格要求：
// info   - user/assistant 必须交替
// info   - 第一条非 system 消息必须是 user
// info   - 最后一条消息必须是 user（chat 请求）
// info 本模块提供可插拔的规则系统，在送入 provider 前校验并修复违规

import type { ModelMessage } from 'ai';

// info 消息规则违规描述
export interface MessageRuleViolation {
  // info 违规规则名称
  ruleName: string;
  // info 违规说明
  message: string;
  // info 违规发生的消息索引（可选）
  index?: number;
}

// info 消息规则定义
export interface MessageRule {
  // info 规则唯一名称
  name: string;
  // info 校验函数：检测违规，返回违规列表（空列表表示无违规）
  validate: (messages: ModelMessage[]) => MessageRuleViolation[];
  // info 修复函数：自动修复违规，返回修复后的消息列表
  fix: (messages: ModelMessage[]) => ModelMessage[];
}

// info 占位 user 消息内容：插入占位 user 时使用
const PLACEHOLDER_USER_CONTENT = '(请继续)';

// info 内部辅助：将 content（string 或 array）拍平为 parts 数组
// info 空字符串返回空数组，便于合并时拼接
function contentToParts(content: unknown): unknown[] {
  if (typeof content === 'string') {
    return content.length > 0 ? [{ type: 'text', text: content }] : [];
  }
  return Array.isArray(content) ? content : [];
}

// info 内部辅助：合并两条同角色消息的 content
// info system 用字符串拼接；user/assistant 用 parts 数组拼接
function mergeSameRoleContent(prev: ModelMessage, cur: ModelMessage): ModelMessage {
  if (prev.role === 'system') {
    return {
      ...prev,
      content: `${prev.content}\n\n${(cur as typeof prev).content}`,
    } as ModelMessage;
  }
  // info user/assistant：拍平为数组拼接，保留所有 part（text/image/tool-call 等）
  return {
    ...prev,
    content: [
      ...contentToParts((prev as { content: unknown }).content),
      ...contentToParts((cur as { content: unknown }).content),
    ],
  } as ModelMessage;
}

/**
 * 规则1：不允许连续相同角色的 user/assistant 消息
 *
 * 多数 provider 要求 user/assistant 交替，连续同角色会导致 HTTP 400。
 * system 和 tool 消息不参与此规则（system 通常单条，tool 必须紧跟 assistant 的 tool-call）。
 */
export const noConsecutiveSameRole: MessageRule = {
  name: 'noConsecutiveSameRole',
  validate: (messages) => {
    const violations: MessageRuleViolation[] = [];
    for (let i = 1; i < messages.length; i++) {
      const prev = messages[i - 1];
      const cur = messages[i];
      if (prev.role === cur.role && (cur.role === 'user' || cur.role === 'assistant')) {
        violations.push({
          ruleName: 'noConsecutiveSameRole',
          message: `连续两条 ${cur.role} 消息（索引 ${i - 1} 和 ${i}），需合并`,
          index: i,
        });
      }
    }
    return violations;
  },
  fix: (messages) => {
    const out: ModelMessage[] = [];
    for (const msg of messages) {
      const prev = out[out.length - 1];
      // info 前一条不存在或角色不同：直接追加
      if (!prev || prev.role !== msg.role) {
        out.push(msg);
        continue;
      }
      const role = msg.role;
      // info 仅合并 user/assistant/system 的连续同角色；tool 不合并（保持 tool-result 配对）
      if (role !== 'user' && role !== 'assistant' && role !== 'system') {
        out.push(msg);
        continue;
      }
      out[out.length - 1] = mergeSameRoleContent(prev, msg);
    }
    return out;
  },
};

/**
 * 规则2：user/assistant 必须严格交替
 *
 * 跳过 system 和 tool 消息，只检查 user/assistant 序列。
 * 修复方式与 noConsecutiveSameRole 相同（合并连续同角色即实现交替）。
 */
export const alternatingRoles: MessageRule = {
  name: 'alternatingRoles',
  validate: (messages) => {
    const violations: MessageRuleViolation[] = [];
    // info 提取 user/assistant 子序列
    const uaSeq = messages.filter((m) => m.role === 'user' || m.role === 'assistant');
    for (let i = 1; i < uaSeq.length; i++) {
      if (uaSeq[i].role === uaSeq[i - 1].role) {
        violations.push({
          ruleName: 'alternatingRoles',
          message: `user/assistant 序列中索引 ${i - 1} 和 ${i} 角色相同（${uaSeq[i].role}），未交替`,
          index: i,
        });
      }
    }
    return violations;
  },
  // info 合并连续同角色即实现交替，复用 noConsecutiveSameRole 的修复逻辑
  fix: noConsecutiveSameRole.fix,
};

/**
 * 规则3：第一条非 system 消息必须是 user
 *
 * provider 要求对话以 user 开头。若历史片段以 assistant 开头，需在前面插入占位 user。
 */
export const firstMessageMustBeUser: MessageRule = {
  name: 'firstMessageMustBeUser',
  validate: (messages) => {
    const first = messages.find((m) => m.role !== 'system');
    if (!first) {
      return [{ ruleName: 'firstMessageMustBeUser', message: '消息列表中没有非 system 消息' }];
    }
    if (first.role !== 'user') {
      return [
        {
          ruleName: 'firstMessageMustBeUser',
          message: `第一条非 system 消息角色为 ${first.role}，应为 user`,
        },
      ];
    }
    return [];
  },
  fix: (messages) => {
    const firstNonSystemIdx = messages.findIndex((m) => m.role !== 'system');
    // info 全是 system 或空列表：无需处理
    if (firstNonSystemIdx === -1) return messages;
    if (messages[firstNonSystemIdx].role === 'user') return messages;

    // info 在第一个非 system 消息前插入占位 user
    const placeholder = { role: 'user', content: PLACEHOLDER_USER_CONTENT } as ModelMessage;
    const result = [...messages];
    result.splice(firstNonSystemIdx, 0, placeholder);
    return result;
  },
};

/**
 * 规则4：最后一条消息必须是 user（用于 chat 请求）
 *
 * chat 请求要求以 user 结尾，模型才能生成回复。
 * 若末尾是 assistant/tool，追加占位 user 消息。
 */
export const lastMessageMustBeUser: MessageRule = {
  name: 'lastMessageMustBeUser',
  validate: (messages) => {
    if (messages.length === 0) return [];
    const last = messages[messages.length - 1];
    if (last.role !== 'user') {
      return [
        {
          ruleName: 'lastMessageMustBeUser',
          message: `最后一条消息角色为 ${last.role}，应为 user`,
          index: messages.length - 1,
        },
      ];
    }
    return [];
  },
  fix: (messages) => {
    if (messages.length === 0) {
      return [{ role: 'user', content: PLACEHOLDER_USER_CONTENT } as ModelMessage];
    }
    const last = messages[messages.length - 1];
    if (last.role === 'user') return messages;
    return [...messages, { role: 'user', content: PLACEHOLDER_USER_CONTENT } as ModelMessage];
  },
};

// info 默认规则集：合并连续同角色 + 确保首条非 system 为 user + 确保最后是 user
// info provider 对首条消息角色有硬要求（assistant/tool 首条会 400），三条均为最低要求
export const DEFAULT_MESSAGE_RULES: MessageRule[] = [
  noConsecutiveSameRole,
  firstMessageMustBeUser,
  lastMessageMustBeUser,
];

/**
 * 校验消息序列是否符合规则
 *
 * @param messages 待校验的消息列表
 * @param rules 规则列表（默认使用 DEFAULT_MESSAGE_RULES）
 * @returns 违规列表（空列表表示全部通过）
 */
export function validateMessages(
  messages: ModelMessage[],
  rules: MessageRule[] = DEFAULT_MESSAGE_RULES,
): MessageRuleViolation[] {
  const violations: MessageRuleViolation[] = [];
  for (const rule of rules) {
    violations.push(...rule.validate(messages));
  }
  return violations;
}

/**
 * 自动修复消息序列违规
 *
 * 按规则顺序依次应用修复，每条规则的修复结果作为下一条规则的输入。
 * 修复是幂等的：对已合规的消息列表再次修复不会产生变化。
 *
 * @param messages 待修复的消息列表
 * @param rules 规则列表（默认使用 DEFAULT_MESSAGE_RULES）
 * @returns 修复后的消息列表
 */
export function fixMessages(
  messages: ModelMessage[],
  rules: MessageRule[] = DEFAULT_MESSAGE_RULES,
): ModelMessage[] {
  let result = [...messages];
  for (const rule of rules) {
    result = rule.fix(result);
  }
  return result;
}
