// info 能力工具入参 schema（主进程侧 ai-sdk 工具注册用）
// info 与 worker 侧 wire schema（capabilityToolCatalog.ts）保持同源：动作枚举与必填字段必须一致

import { z } from 'zod';

/** 外置浏览器方法链单步（方法名 + 参数列表） */
const browserChainStepSchema = z.object({
  method: z.string(),
  args: z.array(z.unknown()).default([]),
});

/** 外置浏览器应用模式子参数（启动指定浏览器 / 接入既有 CDP 端点 / 经 relay 驱动用户浏览器） */
const browserAppSchema = z.object({
  path: z.string().optional().describe('Browser or Electron executable to launch.'),
  cdp_url: z.string().optional().describe('Existing CDP endpoint to attach to.'),
  relay: z.boolean().optional().describe('Drive the user own Chrome through the relay bridge.'),
  tern: z.boolean().optional().describe('Force or opt out of the picture-in-picture surface.'),
  args: z.array(z.string()).optional().describe('Extra CLI args for the launched browser.'),
  target: z.string().optional().describe('Substring used to pick a window of the attached browser.'),
});

/** 外置浏览器视口子参数 */
const browserViewportSchema = z.object({
  width: z.number().optional(),
  height: z.number().optional(),
  scale: z.number().optional(),
});

/** 外置浏览器入参 schema */
export const browserCapabilityInputSchema = z.object({
  action: z
    .enum(['open', 'close', 'run', 'call', 'tabs', 'targets', 'console', 'errors'])
    .describe('Browser action to perform.'),
  name: z.string().optional().describe('Tab name to operate on (defaults to "main").'),
  url: z.string().optional().describe('URL to open (action=open).'),
  app: browserAppSchema.optional().describe('Application mode for the opened tab.'),
  viewport: browserViewportSchema.optional().describe('Viewport of the opened tab.'),
  wait_until: z
    .enum(['load', 'domcontentloaded', 'networkidle0', 'networkidle2'])
    .optional()
    .describe('Navigation wait condition (action=open).'),
  dialogs: z.enum(['accept', 'dismiss']).optional().describe('Auto-handle browser dialogs (action=open).'),
  allowed_domains: z
    .array(z.string())
    .optional()
    .describe('Allowed request hostnames; other navigations and subresources are aborted.'),
  init_scripts: z
    .array(z.string())
    .optional()
    .describe('Document-start JavaScript sources or cwd-relative file paths.'),
  downloads: z.string().optional().describe('Cwd-relative download directory.'),
  user_agent: z.string().optional().describe('Tab user agent override.'),
  ignore_https_errors: z.boolean().optional().describe('Ignore invalid HTTPS certificates.'),
  allow_file_access: z.boolean().optional().describe('Allow file URLs to read local files.'),
  persist: z.boolean().optional().describe('Keep the tab alive across turns.'),
  chain: z
    .array(browserChainStepSchema)
    .optional()
    .describe('Method call chain (action=call).'),
  level: z
    .enum(['log', 'info', 'warn', 'error', 'debug'])
    .optional()
    .describe('Only return console entries at this level (action=console).'),
  since: z
    .number()
    .optional()
    .describe('Return entries captured after this sequence cursor (action=console/errors).'),
  limit: z
    .number()
    .optional()
    .describe('Maximum number of entries to return (action=console/errors).'),
  clear: z
    .boolean()
    .optional()
    .describe('Clear the capture buffer after reading (action=console/errors).'),
  code: z.string().optional().describe('Script source to run in the page (action=run).'),
  fn: z.string().optional().describe('Function body to run in the page (action=run).'),
  args: z.array(z.unknown()).optional().describe('Arguments for fn (action=run).'),
  timeout: z.number().optional().describe('Action timeout in seconds.'),
  all: z.boolean().optional().describe('Close all tabs (action=close).'),
  kill: z.boolean().optional().describe('Kill the browser process (action=close).'),
  headed: z.boolean().optional().describe('Override the browser display mode.'),
});

/** 电脑操作方法链单步（方法名 + 参数列表） */
const computerChainStepSchema = z.object({
  method: z.string(),
  args: z.array(z.unknown()).default([]),
});

/** 电脑操作入参 schema */
export const computerCapabilityInputSchema = z.object({
  action: z
    .enum(['capabilities', 'call', 'run', 'close'])
    .describe('Desktop action to perform.'),
  chain: z
    .array(computerChainStepSchema)
    .optional()
    .describe('Method chain (action=call); at most two steps (one handle hop).'),
  code: z.string().optional().describe('Desktop script source (action=run).'),
  fn: z.string().optional().describe('Serialized function body (action=run).'),
  args: z.array(z.unknown()).optional().describe('Positional arguments for fn (action=run).'),
  read_only: z
    .boolean()
    .optional()
    .describe('Inspection only (action=run): input and mutation blocked.'),
  timeout: z.number().optional().describe('Action timeout in seconds.'),
});
