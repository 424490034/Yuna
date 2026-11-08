/**
 * channelFileReplyTools：渠道通用 Agent 文件回发工具
 *
 * 提供 send_file_to_channel 工具：Agent 在渠道会话中完成文件转换/生成后，
 * 调用此工具把本地文件回发到当前渠道对话。
 * 纯工具定义 + 注入式发送依赖（不直接持有适配器，便于单测）。
 */

import { tool as aiTool, type ToolSet } from 'ai';
import { z } from 'zod';

import { sendFileViaAdapter, MAX_REPLY_FILE_BYTES } from './ChannelFileReplyCore';
import type { ChannelAdapter } from './types';

// info 发送依赖（注入式，适配器 send 由调用方闭包提供）
export interface ChannelFileReplyToolDeps {
  // info 当前渠道适配器
  adapter: ChannelAdapter;
  // info 目标会话（渠道内 chatId）
  externalChatId: string;
  // info 回复的目标消息（可选）
  replyToMessageId?: string;
}

/**
 * 构建 send_file_to_channel 工具（挂载到渠道会话的 ToolSet）
 */
export function buildChannelFileReplyTools(deps: ChannelFileReplyToolDeps): ToolSet {
  const tools: ToolSet = {
    send_file_to_channel: aiTool({
      description:
        '把本地文件发送给当前渠道对话的用户（如转换/处理后的产物）。文件必须为绝对路径，' +
        `大小不超过 ${Math.round(MAX_REPLY_FILE_BYTES / 1024 / 1024)}MB。调用成功返回渠道消息 ID。`,
      inputSchema: z.object({
        abs_path: z.string().describe('待发送文件的绝对路径'),
        filename: z.string().optional().describe('发送时显示的文件名（缺省取路径文件名）'),
      }),
      execute: async (input: { abs_path: string; filename?: string }): Promise<string> => {
        const result = await sendFileViaAdapter(deps.adapter, deps.externalChatId, input.abs_path, {
          replyToMessageId: deps.replyToMessageId,
          filename: input.filename,
        });
        if (!result.ok) {
          return JSON.stringify({ ok: false, error: result.error });
        }
        return JSON.stringify({ ok: true, externalMessageId: result.externalMessageId });
      },
    }),
  };
  return tools;
}
