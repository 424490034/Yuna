// info 统一浏览器能力入参 schema（主进程侧 ai-sdk 工具注册用）
// info 与 worker 侧 wire schema 保持同口径：动作枚举、顶层键与必填字段必须一致

import { z } from 'zod';
import { BROWSER_CAPABILITY_ACTIONS } from '../../../ai/tools/ide/capabilityToolCatalog';

/** 主进程侧 act 操作枚举（与目录常量保持同口径） */
const ACT_OPERATIONS = ['click', 'fill', 'press_key', 'hover', 'scroll', 'wait', 'navigate'] as const;

/** 外置浏览器方法链单步（方法名 + 参数列表） */
const browserChainStepSchema = z.object({
  method: z.string(),
  args: z.array(z.unknown()),
});

/** 外置浏览器视口子参数 */
const browserViewportSchema = z.object({
  width: z.number().optional(),
  height: z.number().optional(),
  scale: z.number().optional(),
});

/** 统一浏览器入参 schema */
export const browserCapabilityInputSchema = z.object({
  action: z.enum(BROWSER_CAPABILITY_ACTIONS).describe('Browser operation to perform.'),
  name: z
    .string()
    .optional()
    .describe(
      'Tab name for the full protocol (defaults to "main"); accessible name for simplified act.',
    ),
  url: z.string().optional().describe('URL for open.'),
  app: z
    .string()
    .optional()
    .describe(
      'Browser to drive: "relay", "webkit", "chromium", "own", "auto", a loopback CDP endpoint URL, or an allowed browser executable path.',
    ),
  argv: z.array(z.string()).optional().describe('Extra CLI args when app is an executable path.'),
  target: z
    .string()
    .optional()
    .describe('URL/title substring picking the page to drive.'),
  viewport: browserViewportSchema.optional().describe('Viewport of the opened tab.'),
  wait_until: z
    .enum(['load', 'domcontentloaded', 'networkidle', 'networkidle0', 'networkidle2'])
    .optional()
    .describe('Navigation wait condition (action=open).'),
  dialogs: z
    .enum(['accept', 'dismiss'])
    .optional()
    .describe('Auto-handle browser dialogs (action=open).'),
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
  insecure: z.boolean().optional().describe('Ignore invalid HTTPS certificates.'),
  persist: z.boolean().optional().describe('Keep the tab alive across turns.'),
  chain: z.array(browserChainStepSchema).optional().describe('Method call chain (action=call).'),
  level: z
    .enum(['log', 'info', 'warn', 'error', 'debug'])
    .optional()
    .describe('Only return console entries at this level (action=console).'),
  since: z.number().optional().describe('Return entries captured after this sequence cursor.'),
  limit: z.number().optional().describe('Maximum number of entries to return.'),
  clear: z.boolean().optional().describe('Clear the capture buffer after reading.'),
  code: z.string().optional().describe('Script source to run in the engine runtime (action=run).'),
  fn: z.string().optional().describe('Function body to run in the engine runtime (action=run).'),
  args: z.array(z.unknown()).optional().describe('Arguments for fn (action=run).'),
  timeout: z.number().optional().describe('Action timeout in seconds.'),
  all: z.boolean().optional().describe('Close all tabs (action=close).'),
  kill: z.boolean().optional().describe('Kill the browser process (action=close).'),
  headed: z.boolean().optional().describe('Override the browser display mode.'),
  selector: z.string().optional().describe('CSS selector for simplified act.'),
  role: z.string().optional().describe('ARIA role for simplified act.'),
  text: z.string().optional().describe('Text to enter or match for simplified act.'),
  key: z.string().optional().describe('Keyboard key for simplified act.'),
  operation: z.enum(ACT_OPERATIONS).optional().describe('Interaction operation for simplified act.'),
  value: z.string().optional().describe('Value for a simplified act fill or scroll operation.'),
  full_page: z.boolean().optional().describe('Capture the whole page for simplified screenshot.'),
  path: z.string().optional().describe('Workspace-relative screenshot output path.'),
  timeout_ms: z.number().optional().describe('Operation timeout in milliseconds for simplified actions.'),
});
