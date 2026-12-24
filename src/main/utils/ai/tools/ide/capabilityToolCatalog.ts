// info 统一浏览器工具模型契约：动作由运行时按外置、内置、CUA 的能力可用性选择执行路径。

/** 统一浏览器工具描述 */
export const BROWSER_CAPABILITY_DESCRIPTION =
  'Control a browser for the current task. The runtime selects the user selected external browser first, then the IDE built-in browser, and finally enabled computer control when available. When this tool is called from the Edge browser window sidebar, every action targets that same window and its tabs instead. Actions: status (inspect current target), open (navigate or open a URL), snapshot (read the accessibility/page snapshot), act (perform one page interaction), screenshot (capture the current page), close (close the current tab). Login, page, website, and interaction errors are real task results. When the user asks for browser status/snapshot/screenshot or browser actions explicitly, call this tool directly instead of loading external browser CLI workflows or skills; external CLI skills must not intercept an explicit request to this tool.';

/** 统一浏览器动作枚举 */
export const BROWSER_CAPABILITY_ACTIONS = [
  'status',
  'open',
  'snapshot',
  'act',
  'screenshot',
  'close',
] as const;

/** 统一浏览器参数 wire schema */
export const BROWSER_CAPABILITY_PARAMETERS: Record<string, unknown> = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: [...BROWSER_CAPABILITY_ACTIONS],
      description: 'Browser operation to perform.',
    },
    url: { type: 'string', description: 'URL for open.' },
    target: { type: 'string', description: 'Visible page title or URL fragment.' },
    selector: { type: 'string', description: 'CSS selector for act.' },
    role: { type: 'string', description: 'ARIA role for act.' },
    name: { type: 'string', description: 'Accessible name for act.' },
    text: { type: 'string', description: 'Text to enter or match.' },
    key: { type: 'string', description: 'Keyboard key for an act.' },
    operation: {
      type: 'string',
      enum: ['click', 'fill', 'press_key', 'hover', 'scroll', 'wait', 'navigate'],
      description: 'Interaction operation for act.',
    },
    value: { type: 'string', description: 'Value for a fill or scroll operation.' },
    full_page: { type: 'boolean', description: 'Capture the whole page for screenshot.' },
    path: { type: 'string', description: 'Workspace-relative screenshot output path.' },
    timeout_ms: { type: 'number', description: 'Operation timeout in milliseconds.' },
  },
  required: ['action'],
  additionalProperties: false,
};
