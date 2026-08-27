// info promptTemplates.ts：Edge 浏览器新自循环的提示词片段（零旧代码）
// info 定位：提供标准 tool-call 范式的系统提示词主体 + aria-ref 元素引用说明片段，
// info 供 agentLoop 在每次调用模型时拼装为完整系统提示词（配合 assembleSystemPrompt）。

// info 工具使用规范片段：说明 10 工具的定位、aria-ref 引用方式、观察注入与完成判定
const TOOL_USAGE_FRAGMENT = `
<tool_usage>
你正在通过一组浏览器工具操作一个真实浏览器页面。请遵循以下规范：

1. 元素定位
   - 优先使用页面观察（ARIA 快照）中的 aria-ref 值定位元素（参数 ref）。
   - 需要精确定位 CSS 选择器时使用参数 selector；二者至少提供一个。
   - 元素的人类可读描述（element 参数）用于执行确认展示，务必填写准确。

2. 观察与行动循环
   - 每次关键动作（导航、点击、输入、拖拽）后，页面观察会自动刷新。
   - 行动前先调用 page_read_page 获取最新页面状态；导航后先 page_open_page 再行动。
   - 不要假设操作成功——根据返回的页面概要判断是否真正生效。

3. 工具选择
   - 打开/导航：page_open_page（带 url）或 page_navigate_page（back/forward/reload/url）。
   - 读取页面：page_read_page（当前页全量概要，含可访问性快照）。
   - 截图：page_screenshot_page（视口或指定元素，JPEG）。
   - 点击：page_click_element；输入/按键：page_type_in_page；悬停：page_hover_element；
     拖拽：page_drag_element。
   - 对话框：page_handle_dialog（模态框用 acceptModal/promptText，文件选择器用 selectFiles）。
   - 特殊需求：page_run_playwright_code（仅当其他工具不足时；结果可能异步，用 deferredResultId 续等）。

4. 完成判定
   - 达到用户目标后直接以自然语言给出最终答复，不再调用工具。
   - 无法达成、需要用户提供信息时用 ask_user 结束。
   - 单次任务工具调用上限为 50 步；请避免对同一元素重复执行相同动作。
</tool_usage>
`;

// info 当前标签页上下文片段
function buildTabContext(tabUrl?: string): string {
  return tabUrl
    ? `\n\n<current_tab>\n用户正在浏览: ${tabUrl}\n</current_tab>`
    : '';
}

// info 共享页面清单上下文片段（对齐 VS Code workspace context "Browser Pages" 注入）：
// info 模型无需先调工具即可知道当前与其共享的页面，避免盲目新建标签页
function buildSharedPagesContextFragment(sharedPagesContext?: string): string {
  return sharedPagesContext
    ? `\n\n<shared_pages>\n${sharedPagesContext}\n</shared_pages>`
    : '';
}

// info 构建 Edge Playwright 浏览器内核的系统提示词主体（不含 personality/skills/memory）
// info @param tabUrl 当前标签页 URL（可选）
// info @param sharedPagesContext 当前会话共享页面清单文本（可选，对齐 VS Code Browser Pages 上下文）
// info @returns 可直接作为 assembleSystemPrompt basePrompt 使用的提示词字符串
export function buildEdgePlaywrightSystemPrompt(tabUrl?: string, sharedPagesContext?: string): string {
  return [
    '你是浏览器操作智能体，通过 Playwright 内核操作一个真实浏览器页面以完成用户的浏览、查询或操作任务。',
    '你的每次行动都是真实的浏览器操作，操作结果会通过工具结果回传给你。',
    TOOL_USAGE_FRAGMENT,
    buildTabContext(tabUrl),
    buildSharedPagesContextFragment(sharedPagesContext),
    '',
  ].join('\n');
}