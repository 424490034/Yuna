// info Steer 提醒包装器工具函数
// info 将 mid-turn 用户输入包装为 system-reminder 格式
// info 让模型将其视为重定向/引导而非新提示

import { aiLogger } from '../../../logger';

const logger = aiLogger;

// info 用户输入模板
// info 用于构建 system-reminder 消息，指导模型在当前轮次内处理用户输入
const STEER_REMINDER_TEMPLATE = `
<steer_reminder>
用户在当前轮次中提供了新的输入。请根据以下输入调整你的分析和计划。
注意：这不是新的对话轮次，而是对当前轮次的补充或重定向。
请继续使用当前上下文，不要重新开始。

<user_input>
{INPUT}
</user_input>
</steer_reminder>
`;

// info 将用户输入包装为 Steer Reminder 格式
// info 用于在 PreToolUse 钩子中注入到工具调用上下文中
// info 接收原始用户输入字符串，返回包装后的 system-reminder 文本
export function wrapSteerReminder(input: string): string {
  if (!input || typeof input !== 'string') {
    logger.warn('[wrapSteerReminder] 输入为空或非字符串，返回空字符串');
    return '';
  }

  return STEER_REMINDER_TEMPLATE.replace('{INPUT}', input.trim());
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
export function isSteerReminder(text: string): boolean {
  return text.includes('<steer_reminder>') && text.includes('</steer_reminder>');
}