// info 统一浏览器工具模型契约：外置浏览器走完整协议，内置浏览器与电脑控制支持简化动作。
// info 本模块不含任何上游依赖，主进程可直接引入用于工具注册。

/**
 * 统一浏览器工具描述（模型可见）
 * 权威文案在提示词资源 `resources/builtin-prompts/tool/browser.md`，本常量仅在资源缺失时作为回落串使用。
 */
export const BROWSER_CAPABILITY_DESCRIPTION = [
  'Control an external browser instance (a separate browser window, independent from the IDE built-in browser).',
  'Actions: open (open a URL in a named tab), close (close one tab or all), call (invoke a tab method chain),',
  'run (execute a script with tab/page handles; page globals like document are not in scope — use tab.evaluate or call for page JS),',
  'tabs (list open tabs), targets (list attachable pages of an attached browser), console (read captured page console messages),',
  'errors (read uncaught exceptions and failed requests).',
  'Simplified compatibility actions status (inspect current target), snapshot (read the accessibility/page snapshot),',
  'act (perform one page interaction with operation/selector/text/value) and screenshot (capture the current page)',
  'are handled by the built-in browser or computer control when available.',
  'The browser window is visible on the user desktop; the user may watch and take over at any time.',
  'By default Yuna prefers the user everyday Chromium session through the relay, and falls back to a persistent Yuna-only profile when the relay extension is not connected.',
  'Prefer reading page content over guessing: use call with the text/html/ariaSnapshot methods to inspect a page',
  'before interacting with it.',
  'When the user asks for browser status/snapshot/screenshot or browser actions explicitly, call this tool directly instead of loading external browser CLI workflows or skills; external CLI skills must not intercept an explicit request to this tool.',
].join(' ');

/** 统一浏览器动作枚举（前 6 个为内置/CUA 简化协议，后 6 个为外置浏览器完整协议） */
export const BROWSER_CAPABILITY_ACTIONS = [
  'status',
  'open',
  'snapshot',
  'act',
  'screenshot',
  'close',
  'run',
  'call',
  'tabs',
  'targets',
  'console',
  'errors',
] as const;

/** 外置浏览器后端关键字（其余 app 取值按 CDP 端点 URL 或可执行文件路径解释） */
export const BROWSER_APP_KEYWORDS = ['relay', 'webkit', 'chromium', 'own', 'auto'] as const;

/** 统一浏览器参数 wire schema（完整外置协议 + 内置/CUA 简化动作字段） */
export const BROWSER_CAPABILITY_PARAMETERS: Record<string, unknown> = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: [...BROWSER_CAPABILITY_ACTIONS],
      description: 'Browser operation to perform.',
    },
    name: {
      type: 'string',
      description:
        'Tab name to operate on for the full protocol (defaults to "main"); accessible name for simplified act.',
    },
    url: {
      type: 'string',
      description: 'URL for open (full protocol) or simplified open.',
    },
    app: {
      type: 'string',
      description:
        'Browser to drive: "relay" (the user\'s Chrome through the relay), "webkit", "chromium" (managed), "own" (Yuna\'s own browser: WebKit if installed, else Chromium), "auto" (default choice without the relay), a CDP endpoint URL to attach to, or an executable path to spawn.',
    },
    argv: {
      type: 'array',
      items: { type: 'string' },
      description: 'Extra CLI args when app is an executable path.',
    },
    target: {
      type: 'string',
      description:
        'URL/title substring picking the page to drive; adopts the user\'s page/tab (or its id).',
    },
    viewport: {
      type: 'object',
      description: 'Viewport of the opened tab.',
      properties: {
        width: { type: 'number' },
        height: { type: 'number' },
        scale: { type: 'number' },
      },
      additionalProperties: false,
    },
    wait_until: {
      type: 'string',
      enum: ['load', 'domcontentloaded', 'networkidle', 'networkidle0', 'networkidle2'],
      description: 'Navigation wait condition (action=open).',
    },
    dialogs: {
      type: 'string',
      enum: ['accept', 'dismiss'],
      description: 'Auto-handle browser dialogs (action=open).',
    },
    allowed_domains: {
      type: 'array',
      items: { type: 'string' },
      description: 'Allowed request hostnames; other navigations and subresources are aborted.',
    },
    init_scripts: {
      type: 'array',
      items: { type: 'string' },
      description: 'Document-start JavaScript sources or cwd-relative file paths.',
    },
    downloads: {
      type: 'string',
      description: 'Cwd-relative download directory.',
    },
    user_agent: {
      type: 'string',
      description: 'Tab user agent override.',
    },
    insecure: {
      type: 'boolean',
      description: 'Ignore invalid HTTPS certificates.',
    },
    persist: {
      type: 'boolean',
      description: 'Keep the tab alive across turns instead of being released when idle.',
    },
    chain: {
      type: 'array',
      minItems: 1,
      description:
        'Method call chain (action=call). Each item is { method, args }; pass [] for zero-argument methods.',
      items: {
        type: 'object',
        properties: {
          method: { type: 'string' },
          args: { type: 'array', items: {} },
        },
        required: ['method', 'args'],
        additionalProperties: false,
      },
    },
    level: {
      type: 'string',
      enum: ['log', 'info', 'warn', 'error', 'debug'],
      description: 'Only return console entries at this level (action=console).',
    },
    since: {
      type: 'number',
      description: 'Return entries captured after this sequence cursor (action=console/errors).',
    },
    limit: {
      type: 'number',
      description: 'Maximum number of entries to return (action=console/errors).',
    },
    clear: {
      type: 'boolean',
      description: 'Clear the capture buffer after reading (action=console/errors).',
    },
    code: { type: 'string', description: 'Script source to run in the engine runtime (action=run).' },
    fn: { type: 'string', description: 'Function body to run in the engine runtime (action=run).' },
    args: { type: 'array', items: {}, description: 'Arguments for fn (action=run).' },
    timeout: { type: 'number', description: 'Action timeout in seconds.' },
    all: { type: 'boolean', description: 'Close all tabs (action=close).' },
    kill: { type: 'boolean', description: 'Kill the browser process (action=close).' },
    headed: { type: 'boolean', description: 'Override the configured browser display mode.' },
    selector: { type: 'string', description: 'CSS selector for simplified act.' },
    role: { type: 'string', description: 'ARIA role for simplified act.' },
    text: { type: 'string', description: 'Text to enter or match for simplified act.' },
    key: { type: 'string', description: 'Keyboard key for simplified act.' },
    operation: {
      type: 'string',
      enum: ['click', 'fill', 'press_key', 'hover', 'scroll', 'wait', 'navigate'],
      description: 'Interaction operation for simplified act.',
    },
    value: { type: 'string', description: 'Value for a simplified act fill or scroll operation.' },
    full_page: { type: 'boolean', description: 'Capture the whole page for simplified screenshot.' },
    path: { type: 'string', description: 'Workspace-relative screenshot output path.' },
    timeout_ms: { type: 'number', description: 'Operation timeout in milliseconds for simplified actions.' },
  },
  required: ['action'],
  additionalProperties: false,
};
