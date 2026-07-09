// info AI SDK DevTools Feature
// info 参考 cherry-studio src/main/ai/runtime/aiSdk/params/features/devtools.ts
// info 开发模式下注入 devToolsMiddleware，将请求数据写入本地 store
// info 仅开发模式启用，生产环境不激活

import type { AiPlugin } from '../../aiCore/core/plugins/types';

import type { RequestFeature } from './RequestFeature';

// info 创建 DevTools 插件
function createDevToolsPlugin(): AiPlugin {
  return {
    name: 'ai-sdk-devtools',
    enforce: 'pre',

    // info 配置上下文：注入 devToolsMiddleware
    configureContext: (context) => {
      const ctx = context as Record<string, unknown>;
      const middlewares = (ctx.middlewares as unknown[]) || [];

      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { devToolsMiddleware } = require('@ai-sdk/devtools');
        middlewares.push(devToolsMiddleware());
      } catch {
        // info @ai-sdk/devtools 不可用时静默跳过
      }

      ctx.middlewares = middlewares;
    }
  };
}

// info DevTools Feature — 仅在开发模式启用
// info 检查 process.env.NODE_ENV 或 electron 的 isDev 标志
export const devtoolsFeature: RequestFeature = {
  name: 'ai-sdk-devtools',
  applies: () => {
    // info 仅在开发模式启用
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const electron = require('electron');
      const app = electron.app;
      return !app?.isPackaged;
    } catch {
      // info 无法判断时默认禁用
      return false;
    }
  },
  contributeModelAdapters: () => [createDevToolsPlugin()]
};
