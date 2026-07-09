// info F37-AI浏览器智能体 页面操作工具参数 Schema 定义
// info 定义页面操作工具的参数 Schema 和类型别名

import * as z from 'zod';

// info page_click_element 参数
export const pageClickSchema = z.object({
  elementIndex: z.number().describe('元素索引（来自系统每步自动感知）'),
});
// info page_click_element 参数类型
export type PageClickParams = z.infer<typeof pageClickSchema>;

// info page_input_text 参数
export const pageTypeSchema = z.object({
  elementIndex: z.number().describe('输入框的元素索引'),
  text: z.string().max(10000).describe('要输入的文本'),
  clearBefore: z.boolean().describe('是否先清空已有内容，默认 true').optional(),
  useNativeSetter: z.boolean().describe('是否使用 nativeInputValueSetter（React/Vue 兼容），默认 true').optional(),
});
// info page_input_text 参数类型
export type PageTypeParams = z.infer<typeof pageTypeSchema>;

// info page_scroll 参数
export const pageScrollSchema = z.object({
  elementIndex: z.number().describe('滚动到指定元素（优先于 direction）').optional(),
  direction: z.enum(['up', 'down', 'left', 'right']).describe('滚动方向（elementIndex 未提供时必填）').optional(),
  amount: z.number().min(1).max(100000).describe('滚动像素量（默认 500，仅 direction 模式生效）').optional(),
});
// info page_scroll 参数类型
export type PageScrollParams = z.infer<typeof pageScrollSchema>;

// info page_select_option 参数
export const pageSelectSchema = z.object({
  elementIndex: z.number().describe('下拉框的元素索引'),
  value: z.string().max(1000).describe('要选择的选项值'),
});
// info page_select_option 参数类型
export type PageSelectParams = z.infer<typeof pageSelectSchema>;

// info page_hover 参数
export const pageHoverSchema = z.object({
  elementIndex: z.number().describe('元素索引（来自系统每步自动感知）'),
});
// info page_hover 参数类型
export type PageHoverParams = z.infer<typeof pageHoverSchema>;

// info page_press_key 参数
export const pagePressSchema = z.object({
  elementIndex: z.number().describe('目标元素索引（不传则针对当前焦点元素）').optional(),
  key: z.string().describe('键名：Enter/Escape/Tab/ArrowDown/ArrowUp 等'),
});
// info page_press_key 参数类型
export type PagePressParams = z.infer<typeof pagePressSchema>;

// info page_wait 参数（对齐 page-agent wait 工具）
export const pageWaitSchema = z.object({
  seconds: z.number().min(1).max(10).describe('等待秒数，默认 1，最大 10').optional(),
});
// info page_wait 参数类型
export type PageWaitParams = z.infer<typeof pageWaitSchema>;

// info page_get_element_detail 参数
export const pageGetElementDetailSchema = z.object({
  elementIndex: z.number().describe('元素索引（来自系统每步自动感知）'),
});
// info page_get_element_detail 参数类型
export type PageGetElementDetailParams = z.infer<typeof pageGetElementDetailSchema>;

// info page_screenshot 参数（F37 新增，捕获 webview 当前可视区域）
export const pageScreenshotSchema = z.object({
  returnDataUrl: z.boolean().describe('是否在结果中同时返回 dataUrl（默认 false，仅返回本地文件路径）').optional(),
});
// info page_screenshot 参数类型
export type PageScreenshotParams = z.infer<typeof pageScreenshotSchema>;

// info page_read_content 参数（用于总结页面、内容理解等场景，获取完整正文）
export const pageReadContentSchema = z.object({
  maxLength: z.number().min(500).max(20000).describe('最大提取字符数，默认 10000，最大 20000').optional(),
  focusArea: z.string().describe('聚焦区域 CSS 选择器，仅提取该区域内的文本').optional(),
});
// info page_read_content 参数类型
export type PageReadContentParams = z.infer<typeof pageReadContentSchema>;

// info P2-3: Tab 管理工具 schema
export const pageSwitchTabSchema = z.object({
  tabId: z.string().describe('目标标签页 ID（来自系统每步提供的 tab 列表）'),
});
export type PageSwitchTabParams = z.infer<typeof pageSwitchTabSchema>;

export const pageOpenTabSchema = z.object({
  url: z.string().describe('要打开的 URL（完整地址，含协议）'),
  background: z.boolean().describe('是否在后台打开（不切换过去），默认 false').optional(),
});
export type PageOpenTabParams = z.infer<typeof pageOpenTabSchema>;

export const pageCloseTabSchema = z.object({
  tabId: z.string().describe('要关闭的标签页 ID'),
});
export type PageCloseTabParams = z.infer<typeof pageCloseTabSchema>;

// info page_goto 参数
export const pageGotoSchema = z.object({
  url: z.string().describe('目标 URL（完整地址，含协议）'),
});
export type PageGotoParams = z.infer<typeof pageGotoSchema>;

// info P3: execute_javascript 工具 schema
export const executeJavaScriptSchema = z.object({
  script: z.string().min(1).max(50000).describe('要执行的 JavaScript 代码'),
  tabId: z.string().describe('目标标签页 ID，不传则使用当前 tab').optional(),
  returnByValue: z.boolean().describe('是否按值返回结果（默认 true，false 返回序列化引用）').optional(),
  conversationId: z.string().describe('会话 ID（后端自动填充，模型可省略）').optional(),
});
export type ExecuteJavaScriptParams = z.infer<typeof executeJavaScriptSchema>;

// info agent_step 宏工具参数（对齐 page-agent MacroToolInput 的 {toolName: params} 模式）
// info 反思字段必填（强制跨步记忆链，首步可填 '任务开始'），action 必填
export const agentStepSchema = z.object({
  evaluation_previous_goal: z.string().describe('对上一步动作的评估：成功/失败/不确定，简述原因。首步可填"任务开始，尚无上一步"。'),
  memory: z.string().describe('1-3 句简短记忆，记录当前进度和关键信息，便于后续步骤跟踪。'),
  next_goal: z.string().describe('本步要达成的即时目标和動作，一句话描述。'),
  raw: z.string().describe('模型的原始输出文本（含思考过程和 action JSON）。').optional(),
  action: z.union([
    z.object({ click: z.object({ selector: z.string().describe('目标元素的 #hashID 或 CSS 选择器') }) }),
    z.object({ type: z.object({ selector: z.string().describe('目标元素的 #hashID 或 CSS 选择器'), text: z.string().describe('要输入的文本'), clearBefore: z.boolean().describe('是否先清空，默认 true').optional() }) }),
    z.object({ scroll: z.object({ direction: z.enum(['up', 'down', 'left', 'right']).describe('滚动方向').optional(), amount: z.number().min(1).max(100000).describe('滚动像素量（默认 500）').optional(), selector: z.string().describe('滚动到指定元素的 #hashID').optional() }) }),
    z.object({ select: z.object({ selector: z.string().describe('下拉框的 #hashID 或 CSS 选择器'), value: z.string().describe('要选择的选项 value'), label: z.string().describe('要选择的选项显示文本').optional() }) }),
    z.object({ hover: z.object({ selector: z.string().describe('目标元素的 #hashID 或 CSS 选择器') }) }),
    z.object({ press: z.object({ key: z.string().describe('按键名'), selector: z.string().describe('目标元素的 #hashID（不传则针对焦点）').optional() }) }),
    z.object({ wait: z.object({ seconds: z.number().min(1).max(10).describe('等待秒数，默认 1').optional() }) }),
    z.object({ screenshot: z.object({}) }),
    z.object({ get_element_detail: z.object({ selector: z.string().describe('目标元素的 #hashID 或 CSS 选择器'), attribute: z.string().describe('查询的属性名（不传返回文本）').optional() }) }),
    z.object({ read_content: z.object({ maxDepth: z.number().min(1).max(20).describe('快照最大深度，默认 12').optional() }) }),
    z.object({ ask_user: z.object({ question: z.string().describe('要问用户的问题') }) }),
    z.object({ done: z.object({ doneText: z.string().describe('最终回复文本').optional(), success: z.boolean().describe('是否成功完成，默认 true').optional() }) }),
    z.object({ switch_tab: z.object({ tabId: z.string().describe('目标标签页 ID') }) }),
    z.object({ open_tab: z.object({ url: z.string().describe('要打开的 URL'), background: z.boolean().describe('是否后台打开').optional() }) }),
    z.object({ close_tab: z.object({ tabId: z.string().describe('要关闭的标签页 ID') }) }),
    z.object({ goto: z.object({ url: z.string().describe('要跳转的目标 URL（完整地址，含协议）') }) }),
  ]),
});
// info agent_step 宏工具参数类型
export type AgentStepParams = z.infer<typeof agentStepSchema>;

