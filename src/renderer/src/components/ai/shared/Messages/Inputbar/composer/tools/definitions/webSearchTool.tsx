// info 网络搜索工具定义
// info 提供网络搜索开关，切换 assistant.settings.enableWebSearch 设置

import { WEB_SEARCH_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';

// info 网络搜索运行时上下文类型
type WebSearchToolContext = ToolRenderContext<
  readonly [],
  readonly []
>;

// info 网络搜索运行时组件
// info TODO: 接入真实的 WebSearchButton 组件（../../components/WebSearchButton）
const WebSearchToolRuntime = ({ context: _context }: { context: WebSearchToolContext }) => {

  // info TODO: 实现网络搜索开关注册逻辑
  // info 当前为占位实现，后续需连接到搜索开关 UI

  return null;
};

// info 网络搜索工具定义
const webSearchTool = defineTool({
  key: 'web_search',
  label: WEB_SEARCH_TOOLBAR_MANIFEST.label,

  visibleInScopes: WEB_SEARCH_TOOLBAR_MANIFEST.visibleInScopes,

  composer: {
    runtime: ({ context }) => {
      return <WebSearchToolRuntime context={context} />;
    },
  },
});

export default webSearchTool;