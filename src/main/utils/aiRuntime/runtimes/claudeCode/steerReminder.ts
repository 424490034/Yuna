// info Steer 提醒包装器工具函数
// info 将 mid-turn 用户输入包装为 SDK 官方 <system-reminder> 格式
// info Claude Agent SDK 仅识别 <system-reminder> 标签作为高优先级注入
// info 使用其他标签（如 <steer_reminder>）会退化为普通文本，导致引导被模型忽略

import { aiLogger } from '../../../logger';

const logger = aiLogger;

// info Steer Reminder 内容标识串
// info 用于在不依赖标签名的情况下识别我们自己注入的 steer reminder
// info 因为 <system-reminder> 标签会被其他系统消息复用，只能通过内容特征区分
const STEER_REMINDER_MARKER = '用户在当前轮次中提供了新的输入';

// info 用户输入模板
// info 使用 SDK 官方 <system-reminder> 标签包装，确保被识别为高优先级注入
// info 通过 STEER_REMINDER_MARKER 内容标识区分 steer 与其他 system-reminder
const STEER_REMINDER_TEMPLATE = `
<system-reminder>
${STEER_REMINDER_MARKER}。请根据以下输入调整你的分析和计划。
注意：这不是新的对话轮次，而是对当前轮次的补充或重定向。
请继续使用当前上下文，不要重新开始。

<user_input>
{INPUT}
</user_input>
</system-reminder>
`;

// info 匹配用户输入中伪造的 <system-reminder> 开始/结束标签
// info 含变体形式：< system-reminder >、<system-reminder ...>、</system-reminder>
// info 仅转义精确的分隔符，保留消息中其他普通的 < / > 字符
const SYSTEM_REMINDER_TAG_PATTERN = /<(\/?\s*system-reminder\b[^>]*)>/gi;

// info 转义用户输入中伪造的 <system-reminder> 标签
// info 防止攻击者通过 </system-reminder> 终止包装器并注入伪造的系统指令
// info 将原始标签的尖括号转为 HTML 实体，保留文字内容
function escapeSystemReminderTags(text: string): string {
  return text.replace(SYSTEM_REMINDER_TAG_PATTERN, '&lt;$1&gt;');
}

// info 将用户输入包装为 Steer Reminder 格式
// info 用于在 PreToolUse 钩子中注入到工具调用上下文中
// info 接收原始用户输入字符串，返回包装后的 system-reminder 文本
export function wrapSteerReminder(input: string): string {
  if (!input || typeof input !== 'string') {
    logger.warn('[wrapSteerReminder] 输入为空或非字符串，返回空字符串');
    return '';
  }

  // info 转义用户输入中的 <system-reminder> 标签，防止提示注入
  const safeInput = escapeSystemReminderTags(input.trim());

  return STEER_REMINDER_TEMPLATE.replace('{INPUT}', safeInput);
}

// info 创建 Steer Reminder 的附加上下文说明
// info 用于 hookSpecificOutput.additionalContext
// info 向模型说明当前工具调用已被用户输入重定向
export function createSteerContextMessage(
  toolName: string,
  userInput: string,
): string {
  const truncatedInput = userInput.length > 200
    ? userInput.slice(0, 200) + '...'
    : userInput;

  return `用户在工具 ${toolName} 执行期间提供了新的输入: "${truncatedInput}"。请根据此输入调整后续操作。`;
}

// info 判断字符串是否为 Steer Reminder 格式
// info 用于事件处理中检测是否收到了 steer 消息
// info 由于外层标签已改为 SDK 通用的 <system-reminder>，无法仅凭标签区分
// info 改为检测标签内是否包含 STEER_REMINDER_MARKER 内容标识
export function isSteerReminder(text: string): boolean {
  // info 必须同时满足：被 <system-reminder> 包裹 + 包含 steer 内容标识
  // info 这样可以区分其他来源的 system-reminder（如 SDK 自身注入的环境提示）
  return text.includes('<system-reminder>')
    && text.includes('</system-reminder>')
    && text.includes(STEER_REMINDER_MARKER);
}