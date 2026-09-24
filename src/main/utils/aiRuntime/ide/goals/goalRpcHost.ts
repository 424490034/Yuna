/**
 * goalRpcHost — /goal 用户通道宿主接线（chatRpc startChatSend 拦截消费）
 * 职责：命令解析短路 + 结果 assistant 消息落库；业务全在 goalCommandsCore（GoalModeRuntime 通道）
 */

import { execGoalCommand, parseGoalCommand, setGoalCommandDeps } from './goalCommandsCore';
import type { GoalCommandDeps } from './goalCommandsCore';

/**
 * 注入 /goal 命令层宿主（goalBoot 启动序列调用一次）
 * @param deps goalModeHost 组装的命令依赖
 */
export function initGoalCommandHost(deps: GoalCommandDeps): void {
  setGoalCommandDeps(deps);
}

/**
 * 判断消息是否为 /goal 命令（供 chatRpc 快速短路判断）
 * @param text 用户消息原文
 */
export function isGoalCommandText(text: string): boolean {
  return parseGoalCommand(text) !== null;
}

/**
 * 处理 /goal 命令：执行并把结果文本以 assistant 消息落库
 * @param args.threadId 发布线程（线程绑定 goal 运行时与 workspaceId 解析键）
 * @param args.text 用户消息（/goal ...）
 * @param args.appendAssistant 落库回调（宿主注入：写快照 + 推事件）
 */
export async function handleGoalCommand(args: {
  text: string;
  threadId: string;
  appendAssistant: (text: string) => void;
}): Promise<boolean> {
  const parsed = parseGoalCommand(args.text);
  if (!parsed) {
    return false;
  }
  // info 裸 /goal 走 usage 提示（execGoalCommand usage 分支）
  const result = await execGoalCommand(args.threadId, parsed.sub, parsed.arg);
  args.appendAssistant(result.text);
  return true;
}
