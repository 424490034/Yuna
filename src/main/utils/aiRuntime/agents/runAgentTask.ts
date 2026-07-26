// info runAgentTask - Agent 定时任务业务逻辑
// info 每次触发创建全新的 agent session 执行任务
// info 支持心跳任务、定期摘要、轮询等场景
// info 会话 ID 记录在输出中仅供审计，不跨次复用

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { aiLogger } from '../../logger';
import { startAgentSessionRun } from '../agentSession/startAgentSessionRun';
import type { PersistentMessage } from '../core/session/types';

const logger = aiLogger;

// info 心跳提示词哨兵值，匹配时触发 heartbeat.md 读取
const HEARTBEAT_PROMPT_SENTINEL = '__heartbeat__';

// info 心跳文件名
const HEARTBEAT_FILENAME = 'heartbeat.md';

// info 作业上下文 - 传递给 handler.execute 的上下文
// info 提供取消信号、任务输入、重试次数
export interface JobContext<TInput = unknown> {
  // info 作业唯一标识
  jobId: string;
  // info 作业输入负载
  input: TInput;
  // info 当前尝试次数（从 1 开始）
  attempt: number;
  // info 取消信号
  signal: AbortSignal;
}

// info Agent 任务输入参数
export interface AgentTaskInput {
  // info Agent ID
  agentId: string;
  // info 提示词（心跳任务使用 '__heartbeat__' 哨兵值）
  prompt: string;
  // info 单次任务超时时间（分钟）
  timeoutMinutes: number;
  // info 工作目录路径
  workspacePath: string;
  // info 模型 ID（可选，用于模型锁定）
  modelId?: string;
}

// info Agent 任务输出结果
export interface AgentTaskOutput {
  // info 本次执行创建的会话 ID（仅供审计）
  sessionId: string | null;
  // info 助手回复前 200 字符，或跳过运行的状态标记
  result: string;
}

// info 读取心跳文件内容
// info 包含路径遍历防护，文件不存在或为空时返回 undefined
async function readHeartbeat(workspacePath: string): Promise<string | undefined> {
  // info 工作区路径为空时直接返回
  if (!workspacePath || workspacePath.trim().length === 0) {
    return undefined;
  }

  // info 解析心跳文件完整路径
  const resolved = path.resolve(workspacePath, HEARTBEAT_FILENAME);

  // info 规范化工作区路径用于边界校验
  const normalizedWorkspace = path.resolve(workspacePath);

  // info 路径遍历防护 - 解析后路径必须仍在工作区内
  if (
    !resolved.startsWith(normalizedWorkspace + path.sep) &&
    resolved !== normalizedWorkspace
  ) {
    logger.warn('[runAgentTask] 心跳文件路径遍历被拦截', { path: resolved });
    return undefined;
  }

  try {
    // info 读取文件内容
    const content = await readFile(resolved, 'utf-8');
    const trimmed = content.trim();

    // info 空内容视为无心跳
    if (!trimmed) {
      logger.debug('[runAgentTask] 心跳文件内容为空', { path: resolved });
      return undefined;
    }

    logger.info('[runAgentTask] 读取心跳文件成功', { path: resolved });
    return trimmed;
  } catch (error) {
    // info 文件不存在时静默返回
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      logger.debug('[runAgentTask] 心跳文件不存在', { path: resolved });
      return undefined;
    }

    // info 其他读取错误记录日志但不抛出
    logger.error('[runAgentTask] 读取心跳文件失败', {
      path: resolved,
      error: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
}

// info 组合外部取消信号和任务超时信号
// info 返回合并后的信号和释放定时器的清理函数
function makeRunSignal(
  outerSignal: AbortSignal,
  timeoutMinutes: number | undefined,
): { signal: AbortSignal; dispose: () => void } {
  // info 无超时或非正数时直接使用外部信号
  if (!timeoutMinutes || timeoutMinutes <= 0) {
    return { signal: outerSignal, dispose: () => {} };
  }

  // info 创建超时控制器，自定义清理逻辑确保定时器可被释放
  const timeoutController = new AbortController();
  const timer = setTimeout(
    () =>
      timeoutController.abort(
        new Error(`任务在 ${timeoutMinutes} 分钟后超时`),
      ),
    timeoutMinutes * 60_000,
  );

  // info 合并外部信号和超时信号
  const signal = AbortSignal.any([outerSignal, timeoutController.signal]);
  return { signal, dispose: () => clearTimeout(timer) };
}

// info 从消息列表中提取最后一条助手消息的文本内容
// info 截取前 200 字符作为结果摘要
function extractResultText(messages: PersistentMessage[] | undefined): string {
  // info 无消息时返回完成标记
  if (!messages || messages.length === 0) {
    return 'Completed';
  }

  // info 从后往前查找最后一条助手消息
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role === 'assistant' && msg.content) {
      return msg.content.slice(0, 200) || 'Completed';
    }
  }

  // info 无助手消息时返回完成标记
  return 'Completed';
}

// info 生成确定性的会话 ID（与 startAgentSessionRun 内部逻辑一致）
// info 基于 agentId + workspacePath 生成，相同参数复用同一 session
function generateSessionId(agentId: string, workspacePath: string): string {
  const raw = `${agentId}:${workspacePath}`;
  return raw.replace(/[^a-zA-Z0-9-]/g, '-');
}

// info runAgentTask - 运行单个 Agent 任务的完整流程
// info 接收任务输入，调用 startAgentSessionRun 执行，返回执行结果
export async function runAgentTask(
  ctx: JobContext<AgentTaskInput>,
): Promise<AgentTaskOutput> {
  const { agentId, prompt, timeoutMinutes, workspacePath, modelId } = ctx.input;

  // info 默认会话 ID 为 null，成功后填充
  let sessionId: string | null = null;
  let effectivePrompt = prompt;

  // info 心跳任务处理 - 哨兵值匹配时读取 heartbeat.md
  const isHeartbeat = prompt === HEARTBEAT_PROMPT_SENTINEL;

  if (isHeartbeat) {
    // info 读取心跳文件
    const heartbeatContent = await readHeartbeat(workspacePath);

    // info 无心跳文件时跳过执行
    if (!heartbeatContent) {
      logger.debug('[runAgentTask] 心跳跳过（无心跳文件）', {
        agentId,
        workspacePath,
      });
      return { sessionId: null, result: 'Skipped (no file)' };
    }

    // info 构建心跳提示词
    effectivePrompt = [
      '[Heartbeat]',
      '这是一次周期性心跳检查。以下指令来自你的 heartbeat.md 文件。',
      '请逐项处理，在可能的情况下采取行动，并使用通知工具向用户报告重要结果。',
      '',
      '---',
      heartbeatContent,
    ].join('\n');
  }

  // info 组合取消信号和超时
  const { signal: runSignal, dispose } = makeRunSignal(
    ctx.signal,
    timeoutMinutes,
  );

  // info 生成审计用会话 ID
  sessionId = generateSessionId(agentId, workspacePath);

  logger.info('[runAgentTask] 开始执行任务', {
    agentId,
    workspacePath,
    sessionId,
    isHeartbeat,
    timeoutMinutes,
  });

  try {
    // info 调用统一 agent session 运行入口
    const result = await startAgentSessionRun({
      agentId,
      workspacePath,
      userMessage: effectivePrompt,
      modelId,
      signal: runSignal,
      timeoutMs: timeoutMinutes * 60_000,
    });

    // info 执行失败时抛出错误
    if (!result.success) {
      throw new Error(result.error ?? '任务执行失败');
    }

    // info 提取结果文本
    const resultText = extractResultText(result.messages);

    logger.info('[runAgentTask] 任务执行成功', {
      agentId,
      sessionId,
      durationMs: result.durationMs,
    });

    return {
      sessionId,
      result: resultText,
    };
  } catch (error) {
    // info 捕获所有异常，记录日志后重新抛出
    const errorMessage = error instanceof Error ? error.message : String(error);

    logger.error('[runAgentTask] 任务执行失败', {
      agentId,
      sessionId,
      error: errorMessage,
    });

    throw error;
  } finally {
    // info 释放超时定时器
    dispose();
  }
}
