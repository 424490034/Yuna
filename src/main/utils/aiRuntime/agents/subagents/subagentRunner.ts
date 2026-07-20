// info 子智能体执行器 — 消费 Mastra Agent.stream()，收集输出构建 SubagentPart
// info 子智能体独立 conversationId，记忆隔离由 Mastra 按 memory.thread/resource 自动处理
// info 通过 requestContext 传递 callerAgentType（DynamicArgument 解析必需）

import type { Agent } from '@mastra/core/agent';
import { RequestContext } from '@mastra/core/request-context';
import type { ChunkType } from '@mastra/core/stream';
import type { FeatureAgentType } from '../../core/agentLifecycle';
import type { SubagentConfig } from './types';
import { resolveMastraModel } from './mastraModelResolver';
import { aiLogger } from '../../../logger';
import { publishStreamEvent } from '../../../nodeServer/server/ai/subagent/streamEvents';

// info 子智能体运行时选项
export interface SubagentRunOptions {
  // info Mastra Agent 实例
  agent: Agent;
  // info 子智能体配置（取 name/id 用于 SubagentPart）
  config: Pick<SubagentConfig, 'id' | 'name'>;
  // info 子任务描述
  task: string;
  // info Mastra Memory 标识
  memory: { resource: string; thread: string };
  // info 继承的主 Agent 模型引用（null = 用 Agent 默认）
  inheritedModel: string | null;
  // info 调用方主 Agent 类型（DynamicArgument 解析必需）
  callerAgentType: FeatureAgentType;
  // info 有效禁用工具黑名单（父 Agent + 子 Agent 自身合并去重）
  disabledTools?: string[];
  // info SSE 流标识，非空时实时推送 streamEvent 到前端
  subagentPartId?: string;
  // info 取消信号
  signal?: AbortSignal;
}

// info 子智能体执行结果
export interface SubagentRunResult {
  // info 聚合文本（所有 text-delta 拼接）
  text: string;
  // info 执行状态
  status: 'completed' | 'failed';
  // info 错误信息（status=failed 时）
  error?: string;
  // info 子智能体内部 parts（reasoning + tool-call + tool-result 等）
  // info 前端 SubagentPart 渲染时使用
  parts: Record<string, unknown>[];
}

// info Mastra chunk → 简易 part 转换
function translateChunkToPart(chunk: ChunkType): Record<string, unknown> | null {
  switch (chunk.type) {
    case 'reasoning-delta': {
      return { type: 'reasoning', text: chunk.payload.text, id: `reasoning-${Date.now()}` };
    }
    case 'tool-call': {
      return {
        type: 'tool-call',
        id: chunk.payload.toolCallId ?? `tc-${Date.now()}`,
        toolCallId: chunk.payload.toolCallId,
        toolName: chunk.payload.toolName,
        args: chunk.payload.args,
      };
    }
    case 'tool-result': {
      const resultStr = typeof chunk.payload.result === 'string'
        ? chunk.payload.result
        : JSON.stringify(chunk.payload.result);
      return {
        type: 'tool-result',
        id: `tr-${Date.now()}`,
        toolCallId: chunk.payload.toolCallId,
        toolName: chunk.payload.toolName,
        result: resultStr,
        isError: chunk.payload.isError,
      };
    }
    default:
      return null;
  }
}

// info 执行子智能体，收集全部输出并返回
// info 不实时冒泡 streamEvent（当前无 SSE 写入通道），完成后一次性返回所有 parts
export async function runSubagent(options: SubagentRunOptions): Promise<SubagentRunResult> {
  const { agent, config, task, memory, inheritedModel, callerAgentType, disabledTools, subagentPartId, signal } = options;
  let aggregatedText = '';
  const parts: SubagentRunResult['parts'] = [];
  let failed = false;
  let errorMsg = '';

  try {
    // info 调用 Mastra Agent.stream()，传入 memory 标识 + 继承的模型 + DynamicArgument 上下文
    const requestContext = new RequestContext();
    requestContext.set('callerAgentType', callerAgentType);
    if (inheritedModel) {
      requestContext.set('modelRef', inheritedModel);
    }
    if (disabledTools && disabledTools.length > 0) {
      requestContext.set('disabledTools', disabledTools);
    }
    const streamOptions: Record<string, unknown> = {
      memory,
      requestContext,
    };
    if (inheritedModel) {
      streamOptions.model = await resolveMastraModel(inheritedModel);
    }
    if (signal) {
      streamOptions.abortSignal = signal;
    }

    const streamResult = await agent.stream(task, streamOptions);

    // info 消费 fullStream（ReadableStream），收集 parts + 聚合文本
    const reader = streamResult.fullStream?.getReader();
    if (reader) {
      let reading = true;
      while (reading) {
        const { done, value } = await reader.read();
        if (done) {
          reading = false;
          break;
        }
        // info text-delta 聚合
        if (value.type === 'text-delta' && value.payload?.text) {
          aggregatedText += value.payload.text;
        }
        // info reasoning/tool-call/tool-result 转 part
        const part = translateChunkToPart(value);
        if (part) {
          parts.push(part);
        }
        // info 错误
        if (value.type === 'error') {
          failed = true;
          errorMsg = String(value.payload?.message ?? '');
        }
        // info 实时推送 streamEvent 到前端（跳过无 payload 的 chunk 类型）
        if (subagentPartId && 'payload' in value) {
          publishStreamEvent(subagentPartId, {
            type: value.type,
            agentId: config.id,
            agentName: config.name,
            payload: value.payload,
          });
        }
      }
      // info fullStream 消费完毕，推送完成事件
      if (subagentPartId) {
        publishStreamEvent(subagentPartId, {
          type: 'subagent-complete',
          agentId: config.id,
          agentName: config.name,
          payload: { aggregatedText },
        });
      }
    } else {
      // info 无 fullStream 时，用 text Promise 兜底
      aggregatedText = (await streamResult.text) ?? '';
    }

    // info 最终文本用 streamResult.text（包含完整文本，不遗漏）
    try {
      const finalText = await streamResult.text;
      if (finalText) {
        aggregatedText = finalText;
      }
    } catch {
      // info text 不可用则用已聚合的 text-delta
    }

    if (failed) {
      aiLogger.warn(`[subagentRunner] 子智能体 ${config.id} 执行失败: ${errorMsg}`);
    }

    return {
      text: aggregatedText,
      status: failed ? 'failed' : 'completed',
      error: failed ? errorMsg : undefined,
      parts,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    aiLogger.error(`[subagentRunner] 子智能体 ${config.id} 执行异常: ${errMsg}`);
    return {
      text: aggregatedText,
      status: 'failed',
      error: errMsg,
      parts,
    };
  }
}
