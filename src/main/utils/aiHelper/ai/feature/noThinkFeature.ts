// info noThink Feature
// info  src/main/ai/runtime/aiSdk/params/features/noThink.ts
// info 为 OVMS 后端自动追加 /no_think 后缀到用户消息末尾
// info 当存在 MCP 工具且 Provider 为 OVMS 时激活

import type { AiPlugin } from '../../aiCore/core/plugins/types';

import type { RequestFeature } from './RequestFeature';

// info 创建 noThink 插件 — 追加 /no_think 到用户消息末尾
function createNoThinkPlugin(): AiPlugin {
  return {
    name: 'no-think',
    enforce: 'pre',

    // info 转换参数：为所有 user 角色的最后一个 text 部分追加 /no_think
    transformParams: (params: unknown, _context: unknown): unknown => {
      const p = params as Record<string, unknown>;
      if (!p.prompt || !Array.isArray(p.prompt)) return p;

      const messages = (p.prompt as Array<Record<string, unknown>>).map(
        (message: Record<string, unknown>) => {
          // info 仅处理用户消息
          if (message.role !== 'user') return message;
          if (!Array.isArray(message.content)) return message;

          const content = message.content as Array<Record<string, unknown>>;
          const lastContent = content[content.length - 1];

          // info 最后一个内容是 text 类型时追加后缀
          if (
            lastContent &&
            lastContent.type === 'text' &&
            typeof lastContent.text === 'string'
          ) {
            // info 避免重复追加
            if (!(lastContent.text as string).endsWith('/no_think')) {
              return {
                ...message,
                content: [
                  ...content.slice(0, -1),
                  {
                    ...lastContent,
                    text: (lastContent.text as string) + ' /no_think',
                  },
                ],
              };
            }
          }

          return message;
        },
      );

      return { ...p, prompt: messages };
    },
  } as AiPlugin;
}

// info noThink Feature — OVMS + MCP 工具时激活
export const noThinkFeature: RequestFeature = {
  name: 'no-think',
  applies: (scope) => {
    const providerId =
      scope.sdkConfig?.providerId ??
      (scope.provider?.id as string | undefined) ??
      '';
    return providerId === 'ovms' && scope.mcpToolIds.size > 0;
  },
  contributeModelAdapters: () => [createNoThinkPlugin()],
};
