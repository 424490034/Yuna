// info Edge 配置层 buildUserMessage 单测：观察拼接 + 元素上下文 + 写操作工具判定（refactor-edge-agent-shared-base Task 5）
import {
  buildEdgeUserMessage,
  isWriteActionTool,
} from '../edgePlaywright/edgePrepareStep';

describe('buildEdgeUserMessage', () => {
  it('观察存在时拼【当前页面观察】块 + 用户消息', () => {
    const msg = buildEdgeUserMessage(
      { message: '搜索天气' },
      '标题: Bing',
      undefined,
    );
    expect(msg).toContain('【当前页面观察】');
    expect(msg).toContain('标题: Bing');
    expect(msg).toContain('搜索天气');
  });

  it('观察失败占位文本同样拼入观察块', () => {
    const msg = buildEdgeUserMessage(
      { message: 'hi' },
      '(无法获取当前页面观察，可先尝试 page_open_page 打开页面)',
      undefined,
    );
    expect(msg).toContain('【当前页面观察】');
    expect(msg).toContain('无法获取当前页面观察');
    expect(msg).toContain('hi');
  });

  it('元素上下文存在时拼入【用户选中元素】块', () => {
    const msg = buildEdgeUserMessage(
      { message: '点它' },
      '标题: Bing',
      '【用户选中元素】\n引用 (ref)：e12',
    );
    expect(msg).toContain('【用户选中元素】');
    expect(msg).toContain('点它');
  });

  it('观察与元素上下文均为空时仅返回用户消息', () => {
    const msg = buildEdgeUserMessage({ message: '你好' }, '', undefined);
    expect(msg).toBe('你好');
  });
});

describe('isWriteActionTool', () => {
  it('写操作工具返回 true', () => {
    expect(isWriteActionTool('page_click_element')).toBe(true);
    expect(isWriteActionTool('page_type_in_page')).toBe(true);
    expect(isWriteActionTool('page_navigate_page')).toBe(true);
    expect(isWriteActionTool('page_open_page')).toBe(true);
    page_drag_element_check();
    expect(isWriteActionTool('page_handle_dialog')).toBe(true);
  });

  it('只读工具返回 false', () => {
    expect(isWriteActionTool('page_read_page')).toBe(false);
    expect(isWriteActionTool('page_screenshot_page')).toBe(false);
    expect(isWriteActionTool('page_hover_element')).toBe(false);
    expect(isWriteActionTool('page_run_playwright_code')).toBe(false);
  });
});

// info 拖拽工具判定单独断言（避免上方测试体过长）
function page_drag_element_check(): void {
  expect(isWriteActionTool('page_drag_element')).toBe(true);
}
