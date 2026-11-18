// info 桌面控制工具参数：动作枚举、zod schema 与归一动作构造
// info 输入类动作与管理动作分离，审批分类由动作名决定

import * as z from 'zod';

import type { DesktopInputAction } from '../../../aiRuntime/ide/computer';

/** 输入动作名（需要审批） */
export const INPUT_ACTIONS = [
  'move',
  'click',
  'double_click',
  'type',
  'press',
  'shortcut',
  'drag',
  'scroll',
] as const;

/** 控制管理动作名（停止类无需审批，resume 需要用户确认） */
export const SAFE_ACTIONS = [
  'status',
  'stop',
  'cancel',
  'force_stop',
  'resume',
  'close_session',
] as const;

/** 无需审批的止损动作（停止/取消/强制终止/状态/关闭会话） */
const NO_APPROVAL_ACTIONS = [
  'status',
  'stop',
  'cancel',
  'force_stop',
  'close_session',
] as const;

/** 工具参数 */
export const parameters = z.object({
  action: z
    .enum([...INPUT_ACTIONS, 'open_application', ...SAFE_ACTIONS])
    .describe(
      '桌面控制动作：move/click/double_click/type/press/shortcut/drag/scroll/open_application 需要审批；status/stop/cancel/force_stop/resume/close_session 为管理动作',
    ),
  target: z
    .string()
    .describe('open_application 的目标：应用名、可执行文件路径或文档路径')
    .optional(),
  app: z
    .string()
    .describe('open_application 的指定应用（如 macOS 的 Calculator）')
    .optional(),
  x: z.number().describe('目标 X（物理像素；指定 displayId 时相对显示器左上角）').optional(),
  y: z.number().describe('目标 Y（物理像素；指定 displayId 时相对显示器左上角）').optional(),
  toX: z.number().describe('拖拽终点 X（物理像素）').optional(),
  toY: z.number().describe('拖拽终点 Y（物理像素）').optional(),
  displayId: z
    .string()
    .describe('显示器 id 或序号；指定时 x/y 相对该显示器左上角，与截图坐标帧一致')
    .optional(),
  button: z.enum(['left', 'right', 'middle']).describe('鼠标按键，默认 left').optional(),
  text: z.string().describe('要输入的文本（结果只返回长度，不回显原文）').optional(),
  key: z.string().describe('单键名称，如 enter/tab/escape/a/F5').optional(),
  modifiers: z
    .array(z.string())
    .describe('按键修饰键，如 ctrl/shift/alt/meta')
    .optional(),
  keys: z
    .array(z.string())
    .describe('快捷键按键序列，如 ["ctrl","shift","t"]')
    .optional(),
  deltaY: z.number().describe('垂直滚动量（正数向上，每 120 为一格）').optional(),
  deltaX: z.number().describe('水平滚动量（暂未注入，保留字段）').optional(),
  humanize: z
    .boolean()
    .describe('是否使用人类化指针轨迹（仅 move/click/drag 生效，默认直接定位）')
    .optional(),
});

/** 工具参数类型 */
export type DesktopControlParams = z.infer<typeof parameters>;

/** 判断动作是否需要审批（resume 需用户确认；未知动作按输入类处理，失败关闭） */
export function isDesktopControlInputAction(action: string): boolean {
  return !NO_APPROVAL_ACTIONS.some((name) => name === action);
}

/** 构造归一化动作 */
export function buildAction(params: DesktopControlParams): DesktopInputAction | null {
  const humanize = params.humanize === true;
  const base = {
    ...(params.x !== undefined ? { x: params.x } : {}),
    ...(params.y !== undefined ? { y: params.y } : {}),
    humanize,
  };
  switch (params.action) {
    case 'move':
      return { kind: 'move', ...(base as { x: number; y: number }) };
    case 'click':
      return {
        kind: 'click',
        ...(base as { x: number; y: number }),
        ...(params.button ? { button: params.button } : {}),
        clicks: 1,
      };
    case 'double_click':
      return {
        kind: 'click',
        ...(base as { x: number; y: number }),
        ...(params.button ? { button: params.button } : {}),
        clicks: 2,
      };
    case 'type':
      return params.text !== undefined
        ? { kind: 'type', text: params.text }
        : null;
    case 'press':
      return params.key !== undefined
        ? {
            kind: 'press',
            key: params.key,
            ...(params.modifiers ? { modifiers: params.modifiers } : {}),
          }
        : null;
    case 'shortcut':
      return params.keys !== undefined
        ? { kind: 'shortcut', keys: params.keys }
        : null;
    case 'drag':
      return params.toX !== undefined && params.toY !== undefined
        ? {
            kind: 'drag',
            fromX: params.x ?? 0,
            fromY: params.y ?? 0,
            toX: params.toX,
            toY: params.toY,
            ...(params.button ? { button: params.button } : {}),
            humanize,
          }
        : null;
    case 'scroll':
      return params.deltaY !== undefined
        ? {
            kind: 'scroll',
            deltaY: params.deltaY,
            ...(params.deltaX !== undefined ? { deltaX: params.deltaX } : {}),
          }
        : null;
    default:
      return null;
  }
}

/** 管理动作摘要 */
export function manageSummary(action: string): string {
  switch (action) {
    case 'status':
      return '桌面控制状态读取完成';
    case 'stop':
      return '桌面输入 worker 已停止';
    case 'cancel':
      return '当前桌面输入已取消';
    case 'force_stop':
      return '桌面输入 worker 已被强制终止';
    case 'resume':
      return '用户确认已恢复桌面输入';
    case 'close_session':
      return '电脑控制会话已关闭并释放显示';
    default:
      return '桌面控制动作完成';
  }
}
