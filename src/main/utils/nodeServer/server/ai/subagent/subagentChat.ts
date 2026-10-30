// info 子智能体直接对话处理（单 agent 模式）
// info 当用户 @ 选中子智能体时，不走主 Agent 编排，直接执行该子智能体
// info 子轮由 AiRuntimeCore.streamChat 执行，不依赖外部 Agent 编排框架
import type { ServerResponse } from 'http';
import { getSubagentRegistry } from '../../../../aiRuntime/agents/subagents/SubagentRegistry';
import { runSubagentTurn } from '../../../../aiRuntime/agents/subagents/subagentTurn';
import { aiLogger } from '../../../../logger';

// info 子智能体 SSE 流式对话
// info @param agentId 子智能体标识（builtin:xxx / custom:xxx）
// info @param message 用户消息
// info @param res SSE 响应对象
// info @param abortController 中止控制器
export async function runSubagentChat(
  agentId: string,
  message: string,
  res: ServerResponse,
  abortController: AbortController,
): Promise<void> {
  try {
    // info 校验子智能体存在性
    const registry = getSubagentRegistry();
    await registry.load();
    const config = registry.getById(agentId);
    if (!config) {
      writeSseError(res, '子智能体不存在', 'SUBAGENT_NOT_FOUND');
      return;
    }

    // info 执行子智能体单轮，事件实时写入 SSE
    const result = await runSubagentTurn({
      config,
      task: message,
      // info 预置子智能体继承终端工具池；自定义子智能体保持无调用方工具池的历史行为
      callerAgentType: config.source === 'builtin' ? 'terminal' : undefined,
      inheritedModel: config.modelRef,
      disabledTools: config.disabledTools ?? [],
      conversationId: `direct-${agentId}-${Date.now()}`,
      signal: abortController.signal,
      onChunk: (chunk) => {
        res.write(`event: ${chunk.type}\ndata: ${JSON.stringify(chunk)}\n\n`);
      },
    });

    // info 最终文本以 done 事件收尾（与既有直连对话契约一致）
    if (result.status === 'failed') {
      writeSseError(res, result.error ?? '子智能体执行失败', 'SUBAGENT_CHAT_ERROR');
      return;
    }
    res.write(`event: done\ndata: ${JSON.stringify({ type: 'done', content: result.text })}\n\n`);
    res.end();
  } catch (err) {
    aiLogger.error(`[subagentChat] 子智能体对话失败: ${String(err)}`);
    try {
      writeSseError(res, String(err), 'SUBAGENT_CHAT_ERROR');
    } catch {
      // info SSE 已关闭
    }
  }
}

// info 写入 SSE 错误事件并结束响应
function writeSseError(res: ServerResponse, message: string, code: string): void {
  res.write(`event: error\ndata: ${JSON.stringify({ type: 'error', message, code })}\n\n`);
  res.end();
}
