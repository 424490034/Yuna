// info 网络搜索工具定义
// info 提供网络搜索开关，切换 assistant.settings.enableWebSearch 设置

import { WEB_SEARCH_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';
import { WebSearchToolRuntime } from '../components/WebSearchButton';

// info 网络搜索运行时上下文类型
type WebSearchToolContext = ToolRenderContext<
  readonly ['webSearchEnabled'],
  readonly ['setWebSearchEnabled']
>;

// info 网络搜索工具定义
const webSearchTool = defineTool({
  key: 'web_search',
  label: WEB_SEARCH_TOOLBAR_MANIFEST.label,

  visibleInScopes: WEB_SEARCH_TOOLBAR_MANIFEST.visibleInScopes,

  dependencies: {
    state: ['webSearchEnabled'] as const,
    actions: ['setWebSearchEnabled'] as const,
  },

  composer: {
    runtime: ({ context }) => {
      const ctx = context as unknown as WebSearchToolContext;
      return (
        <WebSearchToolRuntime
          launcher={ctx.launcher}
          assistantId=""
          webSearchEnabled={ctx.state.webSearchEnabled}
          setWebSearchEnabled={ctx.actions.setWebSearchEnabled}
        />
      );
    },
  },
});

export default webSearchTool;