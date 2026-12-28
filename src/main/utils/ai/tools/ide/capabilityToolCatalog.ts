// info 能力工具模型可见契约：描述与参数 schema（worker 与主进程共用同一份）
// info 本模块不含任何上游依赖，主进程可直接引入用于工具注册

/**
 * 外置浏览器工具描述（模型可见）
 * 权威文案在提示词资源 `resources/builtin-prompts/tool/browser.md`（可由用户在提示词面板查看）；
 * 本常量仅在资源目录缺失时作为回落串使用。
 */
export const BROWSER_CAPABILITY_DESCRIPTION = [
  'HIGHEST-PRIORITY web tool: the user selected the external browser, so this tool is the default and highest-priority route for every web task (search, open, read, inspect, click, fill, screenshot, download). Use it first for any web page operation, static or dynamic.',
  'NEVER substitute an MCP or plugin browser tool, a browser CLI through bash, or a skill that drives another browser. web_search / web_fetch / read and CUA are lower priority for web pages; only a Computer Use (cua / cua_run_code) operation already in progress may finish first, then switch back to this tool.',
  'Control an external browser instance (a separate browser window, independent from the IDE built-in browser).',
  'Actions: open (open a URL in a named tab), close (close one tab or all), call (invoke a tab method chain),',
  'run (execute a script with tab/page handles; page globals like document are not in scope — use tab.evaluate or call for page JS),',
  'tabs (list open tabs), targets (list attachable pages of an attached browser), console (read captured page console messages),',
  'errors (read uncaught exceptions and failed requests).',
  'The browser window is visible on the user desktop; the user may watch and take over at any time.',
  'By default Yuna prefers the user everyday Chromium session through the relay, and falls back to a persistent Yuna-only profile when the relay extension is not connected.',
  'Prefer reading page content over guessing: use call with the text/html/ariaSnapshot methods to inspect a page',
  'before interacting with it.',
  'When the user asks for browser status/snapshot/screenshot or browser actions explicitly, call this tool directly instead of loading external browser CLI workflows or skills.',
].join(' ');

/** 外置浏览器动作枚举（与能力执行面动作集合严格一致） */
export const BROWSER_CAPABILITY_ACTIONS = ['open', 'close', 'run', 'call', 'tabs', 'targets', 'console', 'errors'] as const;

/** 外置浏览器后端关键字（其余 app 取值按 CDP 端点 URL 或可执行文件路径解释） */
export const BROWSER_APP_KEYWORDS = ['relay', 'webkit', 'chromium', 'own', 'auto'] as const;

/** 外置浏览器参数 wire schema */
export const BROWSER_CAPABILITY_PARAMETERS: Record<string, unknown> = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: [...BROWSER_CAPABILITY_ACTIONS],
      description: 'Browser action to perform.',
    },
    name: {
      type: 'string',
      description: 'Tab name to operate on (defaults to "main").',
    },
    url: {
      type: 'string',
      description: 'URL to open (action=open).',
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
      enum: ['load', 'domcontentloaded', 'networkidle0', 'networkidle2'],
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
      description: 'Method call chain (action=call). Each item is { method, args }; pass [] for zero-argument methods.',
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
    code: { type: 'string', description: 'Script source to run in the page (action=run).' },
    fn: { type: 'string', description: 'Function body to run in the page (action=run).' },
    args: { type: 'array', items: {}, description: 'Arguments for fn (action=run).' },
    timeout: { type: 'number', description: 'Action timeout in seconds.' },
    all: { type: 'boolean', description: 'Close all tabs (action=close).' },
    kill: { type: 'boolean', description: 'Kill the browser process (action=close).' },
    headed: { type: 'boolean', description: 'Override the configured browser display mode.' },
  },
  required: ['action'],
  additionalProperties: false,
};

