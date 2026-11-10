/**
 * channelOrchestrationTools — 私聊工作区编排工具集
 *
 * 仅在私聊且用户通过编排白名单时注入；每个 handler 再次校验会话类型与用户，
 * 群聊与频道即使拿到工具名也会被服务端拒绝。
 */

import { tool as aiTool, type ToolSet } from 'ai';
import { z } from 'zod';
import type { BotRuntimeProfile } from '../../../../aiRuntime/ide/chat/botRuntimeCore';
import { isOrchestrationUserAllowed } from '../../../../aiRuntime/ide/chat/botRuntimeCore';
import type { InboundMessage } from '../types';
import type { ChannelChatKind } from '../threads/channelThreadCore';
import {
  channelOrchestratorService,
  type ChannelOrchestratorService,
} from './ChannelOrchestratorService';

/** 工具上下文 */
export interface ChannelOrchestrationToolContext {
  /** 渠道账号 */
  accountId: string;
  /** 入站消息 */
  message: InboundMessage;
  /** Bot 运行时档案 */
  profile: BotRuntimeProfile;
  /** 会话类型 */
  chatKind: ChannelChatKind;
  /** 监督线程 id */
  supervisorThreadId: string;
  /** 编排服务（测试可注入） */
  service?: ChannelOrchestratorService;
}

/** 结果序列化 */
function result(value: unknown): string {
  return JSON.stringify(value);
}

/** 错误序列化 */
function failure(error: unknown): string {
  return result({
    ok: false,
    error: error instanceof Error ? error.message : String(error),
  });
}

/** 判断当前上下文是否允许编排 */
function isAllowed(ctx: ChannelOrchestrationToolContext): boolean {
  return (
    ctx.chatKind === 'direct' &&
    isOrchestrationUserAllowed(ctx.profile, ctx.message.externalUserId)
  );
}

/** 编排门禁错误 */
function denied(): string {
  return result({
    ok: false,
    error: '工作区编排仅私聊且仅白名单用户可用',
  });
}

/** 构建私聊工作区编排工具集 */
export function buildChannelOrchestrationTools(
  ctx: ChannelOrchestrationToolContext,
): ToolSet | null {
  if (!isAllowed(ctx)) {
    return null;
  }
  const service = ctx.service ?? channelOrchestratorService;

  const ownership = {
    channelType: ctx.message.channelType,
    accountId: ctx.accountId,
    externalChatId: ctx.message.externalChatId,
  };

  return {
    workspace_list: aiTool({
      description:
        '列出 IDE 已登记工作区。仅私聊可用；返回工作区根、名称与是否当前工作区。',
      inputSchema: z.object({}),
      execute: async (): Promise<string> => {
        if (!isAllowed(ctx)) {
          return denied();
        }
        try {
          return result({ ok: true, workspaces: service.listWorkspaces() });
        } catch (error) {
          return failure(error);
        }
      },
    }),
    thread_list: aiTool({
      description:
        '列出指定工作区的 IDE 线程；返回线程 id、标题、最近活跃与最后消息摘要。多个候选时不要自动选最近线程，先让用户选择。',
      inputSchema: z.object({
        workspaceRoot: z.string().trim().min(1).describe('目标工作区根路径'),
        query: z.string().trim().optional().describe('标题关键词'),
        limit: z.number().int().min(1).max(50).optional().describe('返回条数，默认 20'),
      }),
      execute: async (input): Promise<string> => {
        if (!isAllowed(ctx)) {
          return denied();
        }
        try {
          return result({
            ok: true,
            threads: await service.listThreads(input),
          });
        } catch (error) {
          return failure(error);
        }
      },
    }),
    thread_read: aiTool({
      description:
        '读取指定线程最近对话内容；工具结果会被过滤并截断，仅用于理解上下文。',
      inputSchema: z.object({
        threadId: z.string().trim().min(1).describe('目标线程 id'),
        limit: z.number().int().min(1).max(50).optional().describe('读取条数，默认 20'),
      }),
      execute: async (input): Promise<string> => {
        if (!isAllowed(ctx)) {
          return denied();
        }
        try {
          return result({ ok: true, ...(await service.readThread(input)) });
        } catch (error) {
          return failure(error);
        }
      },
    }),
    thread_create: aiTool({
      description:
        '在目标工作区新建线程。仅在 thread_list 没有可用候选时使用。',
      inputSchema: z.object({
        workspaceRoot: z.string().trim().min(1).describe('目标工作区根路径'),
        title: z.string().trim().min(1).max(100).describe('新线程标题'),
      }),
      execute: async (input): Promise<string> => {
        if (!isAllowed(ctx)) {
          return denied();
        }
        try {
          const threadId = await service.createThread(input);
          return result({ ok: true, threadId });
        } catch (error) {
          return failure(error);
        }
      },
    }),
    thread_send: aiTool({
      description:
        '向目标线程派发推进任务。默认等待 30 秒；超时后任务继续在后台执行，完成后自动推送。调用前必须先通过 thread_list 或 thread_read 明确目标。',
      inputSchema: z.object({
        threadId: z.string().trim().min(1).describe('目标线程 id'),
        text: z.string().trim().min(1).describe('派发内容'),
        waitSeconds: z
          .number()
          .int()
          .min(0)
          .max(300)
          .optional()
          .describe('等待秒数，0 表示立即返回'),
      }),
      execute: async (input): Promise<string> => {
        if (!isAllowed(ctx)) {
          return denied();
        }
        try {
          const sent = await service.sendToThread({
            ...ownership,
            senderId: ctx.message.externalUserId,
            senderName: ctx.message.senderName,
            chatKind: ctx.chatKind,
            supervisorThreadId: ctx.supervisorThreadId,
            targetThreadId: input.threadId,
            text: input.text,
            waitSeconds:
              input.waitSeconds ?? ctx.profile.orchestrationWaitSeconds,
          });
          return result({ ok: sent.status !== 'error', ...sent });
        } catch (error) {
          return failure(error);
        }
      },
    }),
    task_status: aiTool({
      description: '查询当前私聊发起的编排任务状态与最新结果。',
      inputSchema: z.object({
        taskId: z.string().trim().min(1).describe('任务 id'),
      }),
      execute: async (input): Promise<string> => {
        if (!isAllowed(ctx)) {
          return denied();
        }
        try {
          const task = await service.getTask({
            ...ownership,
            taskId: input.taskId,
          });
          return task
            ? result({ ok: true, task })
            : result({ ok: false, error: '任务不存在或不属于当前私聊' });
        } catch (error) {
          return failure(error);
        }
      },
    }),
    task_cancel: aiTool({
      description: '取消当前私聊发起的编排任务，并中止目标线程当前轮次。',
      inputSchema: z.object({
        taskId: z.string().trim().min(1).describe('任务 id'),
      }),
      execute: async (input): Promise<string> => {
        if (!isAllowed(ctx)) {
          return denied();
        }
        try {
          const canceled = await service.cancelTask({
            ...ownership,
            taskId: input.taskId,
          });
          return result({
            ok: canceled,
            error: canceled ? undefined : '任务不存在、已结束或不属于当前私聊',
          });
        } catch (error) {
          return failure(error);
        }
      },
    }),
  };
}
