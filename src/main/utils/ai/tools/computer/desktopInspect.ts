import * as z from 'zod';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { CACHE_PATH } from '../../../../config/folderAssets';
import {
  createDesktopBackend,
  isDesktopError,
  noteComputerActivity,
  type DesktopBackend,
  type DesktopCaptureRequest,
  type DesktopRect,
} from '../../../aiRuntime/ide/computer';
import { getRequestContextValue } from '../../../aiRuntime/core/requestContext';
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { toolError, toolOk } from '../_shared/toolResult';

/** 只读桌面动作 */
type DesktopInspectAction =
  | 'capabilities'
  | 'displays'
  | 'windows'
  | 'applications'
  | 'screenshot'
  | 'ax_snapshot'
  | 'ax_query'
  | 'ax_node'
  | 'ax_children'
  | 'ax_attributes';

/** 区域参数 */
const regionSchema = z.object({
  x: z.number().describe('区域左上角 X（相对显示器，物理像素）'),
  y: z.number().describe('区域左上角 Y（相对显示器，物理像素）'),
  width: z.number().describe('区域宽度（物理像素）'),
  height: z.number().describe('区域高度（物理像素）'),
});

/** 工具参数 */
const parameters = z.object({
  action: z
    .enum([
      'capabilities',
      'displays',
      'windows',
      'applications',
      'screenshot',
      'ax_snapshot',
      'ax_query',
      'ax_node',
      'ax_children',
      'ax_attributes',
    ])
    .describe('只读动作：能力探测、显示器/窗口/应用、截图或控件树读取'),
  displayId: z
    .string()
    .describe('显示器 id 或序号；截图与窗口列表多显示器时显式指定')
    .optional(),
  region: regionSchema
    .describe('截图区域，相对所选显示器左上角；省略则整屏')
    .optional(),
  outputFileName: z
    .string()
    .describe('截图文件名（PNG），默认自动生成；保存到应用缓存目录')
    .optional(),
  windowId: z
    .string()
    .describe('窗口 id（windows 动作返回的十进制句柄）')
    .optional(),
  ref: z.string().describe('控件元素 ref（ax_snapshot/ax_query 返回）').optional(),
  maxDepth: z.number().int().min(1).max(6).describe('控件树最大深度').optional(),
  maxNodes: z
    .number()
    .int()
    .min(1)
    .max(2000)
    .describe('控件树最大节点数')
    .optional(),
  role: z.string().describe('控件角色过滤（如 button/edit/window）').optional(),
  name: z.string().describe('控件名称模糊匹配').optional(),
  value: z.string().describe('控件值模糊匹配').optional(),
  automationId: z.string().describe('控件 AutomationId 精确匹配').optional(),
  limit: z.number().int().min(1).max(200).describe('查询返回上限').optional(),
});

/** 工具参数类型 */
type DesktopInspectParams = z.infer<typeof parameters>;

/** 截图文件名 */
function screenshotFileName(requested?: string): string {
  const safe = (requested ?? '').trim();
  if (safe !== '' && /^[\w.-]+\.png$/i.test(safe)) {
    return safe;
  }
  return `desktop-${Date.now()}-${randomUUID().slice(0, 8)}.png`;
}

/** 构造截图请求 */
async function buildCaptureRequest(
  params: DesktopInspectParams,
): Promise<DesktopCaptureRequest> {
  const directory = path.join(CACHE_PATH, 'computer');
  await fs.mkdir(directory, { recursive: true });
  return {
    displayId: params.displayId,
    region: params.region as DesktopRect | undefined,
    outputPath: path.join(directory, screenshotFileName(params.outputFileName)),
  };
}

/** 读取必填 windowId */
function requireWindowId(params: DesktopInspectParams): string {
  const windowId = (params.windowId ?? '').trim();
  if (windowId === '') {
    throw new Error('该动作需要 windowId，请先执行 windows 获取窗口 id');
  }
  return windowId;
}

/** 读取必填 ref */
function requireRef(params: DesktopInspectParams): string {
  const ref = (params.ref ?? '').trim();
  if (ref === '') {
    throw new Error('该动作需要 ref，请先执行 ax_snapshot 或 ax_query');
  }
  return ref;
}

/** 按动作执行只读操作 */
async function executeAction(
  backend: DesktopBackend,
  params: DesktopInspectParams,
): Promise<unknown> {
  switch (params.action) {
    case 'capabilities':
      return backend.capabilities();
    case 'displays':
      return { displays: await backend.listDisplays() };
    case 'windows':
      return {
        displayId: params.displayId ?? null,
        windows: await backend.listWindows(params.displayId),
      };
    case 'applications':
      return {
        displayId: params.displayId ?? null,
        applications: await backend.listApplications(params.displayId),
      };
    case 'screenshot':
      return backend.capture(await buildCaptureRequest(params));
    case 'ax_snapshot':
      return backend.axSnapshot({
        windowId: requireWindowId(params),
        maxDepth: params.maxDepth,
        maxNodes: params.maxNodes,
      });
    case 'ax_query':
      return backend.axQuery({
        windowId: requireWindowId(params),
        role: params.role,
        name: params.name,
        value: params.value,
        automationId: params.automationId,
        limit: params.limit,
      });
    case 'ax_node':
      return backend.axNode({
        ref: requireRef(params),
        windowId: params.windowId,
      });
    case 'ax_children':
      return backend.axChildren({
        ref: requireRef(params),
        windowId: params.windowId,
      });
    case 'ax_attributes':
      return backend.axAttributes({
        ref: requireRef(params),
        windowId: params.windowId,
      });
  }
}

/** 动作摘要 */
function summarize(action: DesktopInspectAction): string {
  switch (action) {
    case 'capabilities':
      return '桌面能力与权限探测完成';
    case 'displays':
      return '显示器列表读取完成';
    case 'windows':
      return '窗口列表读取完成';
    case 'applications':
      return '运行中应用读取完成';
    case 'screenshot':
      return '桌面截图已保存';
    case 'ax_snapshot':
      return '控件树快照读取完成';
    case 'ax_query':
      return '控件查询完成';
    case 'ax_node':
      return '控件节点读取完成';
    case 'ax_children':
      return '控件子节点读取完成';
    case 'ax_attributes':
      return '控件属性读取完成';
  }
}

/** 模型可见输出 */
function desktopInspectModelOutput(output: unknown): ToolModelOutput {
  if (typeof output !== 'object' || output === null) {
    return { type: 'text', value: String(output) };
  }
  const details = (output as { details?: unknown }).details;
  return { type: 'json', value: details ?? output };
}

/** 电脑控制只读工具：能力探测、截图/窗口/应用列表与 AX 只读查询 */
export const desktopInspect: AnyAgentTool<DesktopInspectParams> = {
  name: 'desktopInspect',
  description:
    '只读检查本机桌面：能力/权限探测、显示器与窗口/应用列表、屏幕或区域截图、控件树与元素查询。' +
    'Windows 支持完整截图与 UI Automation 控件树；macOS 支持截图与窗口/应用列表；Linux X11 支持截图与窗口列表。' +
    '不做点击、输入或值写入。平台缺失的能力（如 macOS/Linux 控件树）会明确拒绝并给出授权或安装提示，不会静默返回空结果。',
  parameters,
  readOnly: true,
  category: 'automation',
  toModelOutput: ({ output }) => desktopInspectModelOutput(output),
  execute: async (params: DesktopInspectParams) => {
    const backend = createDesktopBackend();
    try {
      // info 只读动作读取真实桌面：按轮次/宽限期持有显示，避免读取中途休眠
      if (params.action !== 'capabilities') {
        noteComputerActivity(getRequestContextValue<string>('conversationId'));
      }
      const details = await executeAction(backend, params);
      return toolOk({ summary: summarize(params.action), details });
    } catch (error) {
      if (isDesktopError(error)) {
        const message = error.hint
          ? `${error.message}（${error.hint}）`
          : error.message;
        return toolError({ message, details: { code: error.code } });
      }
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};
