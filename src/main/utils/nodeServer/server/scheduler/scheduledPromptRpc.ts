/**
 * scheduledPromptRpc — 通用定时提示 nodeServer handlers
 *
 * 提供列表/新增/取消；统一读取 requestBody.body，异常收敛为 success=false。
 */

import { scheduledPromptService } from './scheduledPromptService';
import type {
  ScheduledPromptAddInput,
  ScheduledPromptView,
} from './scheduledPromptTypes';

/** handler 入参 */
interface ScheduledPromptHandlerProps {
  /** Express 请求信封 */
  requestBody: { body: Record<string, unknown> };
}

/** 服务最小接口（便于单测注入） */
export interface ScheduledPromptRpcService {
  /** 列表 */
  listPrompts: () => Promise<ScheduledPromptView[]>;
  /** 新增 */
  addPrompt: (input: ScheduledPromptAddInput) => Promise<ScheduledPromptView>;
  /** 取消 */
  cancelPrompt: (id: string) => Promise<ScheduledPromptView>;
}

/** 读取非空字符串 */
function readStr(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 提取错误文案 */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 构造 handler 映射 */
export function createScheduledPromptRpcHandlers(
  service: ScheduledPromptRpcService,
): Record<
  string,
  (props: ScheduledPromptHandlerProps) => Promise<Record<string, unknown>>
> {
  return {
    /** 定时提示列表 */
    schedulerPromptsList: async () => {
      try {
        return { success: true, prompts: await service.listPrompts() };
      } catch (error) {
        return { success: false, error: errorText(error) };
      }
    },
    /** 新增定时提示 */
    schedulerPromptAdd: async ({ requestBody }) => {
      try {
        const prompt = await service.addPrompt({
          prompt: readStr(requestBody.body?.prompt),
          when: readStr(requestBody.body?.when),
        });
        return { success: true, prompt };
      } catch (error) {
        return { success: false, error: errorText(error) };
      }
    },
    /** 取消定时提示 */
    schedulerPromptCancel: async ({ requestBody }) => {
      const id = readStr(requestBody.body?.id);
      if (!id) {
        return { success: false, error: '缺少定时提示 id' };
      }
      try {
        const prompt = await service.cancelPrompt(id);
        return { success: true, prompt };
      } catch (error) {
        return { success: false, error: errorText(error) };
      }
    },
  };
}

/** 默认 handler 映射（供路由注册） */
export const scheduledPromptRpcHandlers =
  createScheduledPromptRpcHandlers(scheduledPromptService);
