// info edgeChatPanelMocks — EdgeChatPanel 集成测试用的面板桩
import type { EdgeTabInfo } from '../../types';

// info 生成 EdgePanel 桩：把当前标签页上下文暴露为 data 属性
export function createEdgePanelMock(
  ReactActual: typeof import('react'),
): Record<string, unknown> {
  // info 面板桩组件
  const MockEdgePanel = (props: {
    tabInfo: EdgeTabInfo | null;
    title?: string;
    className?: string;
  }) =>
    ReactActual.createElement('div', {
      'data-testid': 'edge-panel',
      'data-tab-url': props.tabInfo?.url ?? '',
      'data-tab-title': props.tabInfo?.title ?? '',
      'data-title': props.title ?? '',
      'data-class-name': props.className ?? '',
    });

  return { EdgePanel: MockEdgePanel };
}
