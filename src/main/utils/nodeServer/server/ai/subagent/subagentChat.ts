// info 子智能体直接对话处理（单 agent 模式）
// info 当用户 @ 选中子智能体时，不走主 Agent 编排，直接执行该子智能体
import type { ServerResponse } from 'http';
import { RequestContext } from '@mastra/core/request-context';
import { ensureMastra, getMastra } from '../../../../aiRuntime/mastra/mastraInstance';
import { getSubagentRegistry } from '../../../../aiRuntime/agents/subagents/SubagentRegistry';
import { aiLogger } from '../../../../logger';
// info 中继到渲染侧前剥离思考完整性元数据（signature/redactedData 仅主进程回放消费）
import { stripSdkReasoningIntegrity } from '../shared/sseIntegrityStrip';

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
    const config = registry.getById(agentId);
    if (!config) {
      res.write(`event: error\ndata: ${JSON.stringify({ type: 'error', message: '子智能体不存在', code: 'SUBAGENT_NOT_FOUND' })}\n\n`);
      res.end();
      return;
    }

    // info 获取 Mastra Agent
    await ensureMastra();
    const mastra = getMastra();
    const agent = mastra.getAgentById(agentId);
    if (!agent) {
      res.write(`event: error\ndata: ${JSON.stringify({ type: 'error', message: '子智能体未注册', code: 'SUBAGENT_NOT_REGISTERED' })}\n\n`);
      res.end();
      return;
    }

    // info 调用 Mastra Agent.stream()（注入 DynamicArgument 上下文）
    const requestContext = new RequestContext();
    requestContext.set('callerAgentType', config.source === 'builtin' ? 'terminal' : undefined);
    const streamResult = await agent.stream(message, {
      memory: { resource: 'default-user', thread: `direct-${agentId}-${Date.now()}` },
      requestContext,
      ...(abortController.signal ? { abortSignal: abortController.signal } : {}),
    });

    // info 写入 SSE
    const reader = streamResult.fullStream?.getReader();
    if (reader) {
      let reading = true;
      while (reading) {
        const { done, value } = await reader.read();
        if (done) { reading = false; break; }
        res.write(`event: ${value.type}\ndata: ${JSON.stringify(stripSdkReasoningIntegrity(value))}\n\n`);
      }
    }

    // info 获取最终文本
    const finalText = await streamResult.text;
    if (finalText) {
      res.write(`event: done\ndata: ${JSON.stringify({ type: 'done', content: finalText })}\n\n`);
    }

    res.end();
  } catch (err) {
    aiLogger.error(`[subagentChat] 子智能体对话失败: ${String(err)}`);
    try {
      res.write(`event: error\ndata: ${JSON.stringify({ type: 'error', message: String(err), code: 'SUBAGENT_CHAT_ERROR' })}\n\n`);
      res.end();
    } catch {
      // info SSE 已关闭
    }
  }
}
