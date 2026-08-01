// info 快捷短语工具定义
// info 提供快捷短语插入功能，允许用户快速插入预设文本

import { QUICK_PHRASES_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';

// info 快捷短语运行时上下文类型
type QuickPhrasesToolContext = ToolRenderContext<
  readonly [],
  readonly ['onTextChange']
>;

// info 快捷短语运行时组件
// info TODO: 接入真实的 QuickPhrasesButton 组件（../../components/QuickPhrasesButton）
const QuickPhrasesToolRuntime = ({ context: _context }: { context: QuickPhrasesToolContext }) => {

  // info TODO: 实现快捷短语面板注册逻辑
  // info 当前为占位实现，后续需连接到快捷短语选择器 UI

  return null;
};

// info 快捷短语工具定义
const quickPhrasesTool = defineTool({
  key: 'quick_phrases',
  label: QUICK_PHRASES_TOOLBAR_MANIFEST.label,

  visibleInScopes: QUICK_PHRASES_TOOLBAR_MANIFEST.visibleInScopes,

  dependencies: {
    actions: ['onTextChange'] as const,
  },

  composer: {
    runtime: ({ context }) => {
      return <QuickPhrasesToolRuntime context={context} />;
    },
  },
});

export default quickPhrasesTool;