// info 统一浏览器能力入参 schema（主进程侧 ai-sdk 工具注册用）
// info 与 worker 侧 wire schema 保持同口径：动作枚举、顶层键与必填字段必须一致

import { z } from 'zod';

/** 主进程侧统一动作枚举（与目录常量保持同口径） */
const BROWSER_ACTIONS = ['status', 'open', 'snapshot', 'act', 'screenshot', 'close'] as const;

/** 主进程侧 act 操作枚举（与目录常量保持同口径） */
const ACT_OPERATIONS = ['click', 'fill', 'press_key', 'hover', 'scroll', 'wait', 'navigate'] as const;

/** 统一浏览器入参 schema */
export const browserCapabilityInputSchema = z.object({
  action: z
    .enum(BROWSER_ACTIONS)
    .describe('Browser operation to perform.'),
  url: z.string().optional().describe('URL for open.'),
  target: z
    .string()
    .optional()
    .describe('Visible page title or URL fragment.'),
  selector: z.string().optional().describe('CSS selector for act.'),
  role: z.string().optional().describe('ARIA role for act.'),
  name: z.string().optional().describe('Accessible name for act.'),
  text: z.string().optional().describe('Text to enter or match.'),
  key: z.string().optional().describe('Keyboard key for an act.'),
  operation: z.enum(ACT_OPERATIONS).optional().describe('Interaction operation for act.'),
  value: z.string().optional().describe('Value for a fill or scroll operation.'),
  full_page: z.boolean().optional().describe('Capture the whole page for screenshot.'),
  path: z.string().optional().describe('Workspace-relative screenshot output path.'),
  timeout_ms: z.number().optional().describe('Operation timeout in milliseconds.'),
});


