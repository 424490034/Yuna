import * as z from 'zod';
import { desktopCapturer, nativeImage, screen } from 'electron';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { CACHE_PATH } from '../../../../config/folderAssets';

// info 截图含 display 对象（结构复杂），用宽松 details + 不启用 strict
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { toolError, toolOk } from '../_shared/toolResult';

// info 格式化两位数字
function formatTwo(n: number): string {
  return String(n).padStart(2, '0');
}

// info 生成截图文件名
export function makeFileName(prefix: string): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = formatTwo(d.getMonth() + 1);
  const dd = formatTwo(d.getDate());
  const hh = formatTwo(d.getHours());
  const mi = formatTwo(d.getMinutes());
  const ss = formatTwo(d.getSeconds());
  const id = randomUUID().slice(0, 8);
  return `${prefix}-${yyyy}${mm}${dd}-${hh}${mi}${ss}-${id}.png`;
}

// info 限制数值范围
function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

// info takeScreenshot 工具参数定义
const parameters = z.object({
  type: z.enum(['screen', 'window']).describe('截图类型：screen（全屏/显示器）或 window（指定窗口）'),
  displayId: z.number().describe('截图目标显示器 ID（type=screen 时可用）').optional(),
  windowTitle: z.string().describe('窗口标题关键字（type=window 时必填，支持模糊匹配）').optional(),
  exactMatch: z.boolean().describe('窗口标题是否精确匹配（默认 false）').optional(),
  outputFileName: z.string().describe('输出文件名（不含目录），默认自动生成').optional(),
  returnDataUrl: z.boolean().describe('是否同时返回 DataURL（默认 false）').optional(),
});

// info takeScreenshot 工具参数类型
type TakeScreenshotParams = {
  type: 'screen' | 'window';
  displayId?: number;
  windowTitle?: string;
  exactMatch?: boolean;
  outputFileName?: string;
  returnDataUrl?: boolean;
};

// info D5: 截图成功输出 Schema — 含文件路径、类型、可选窗口名/display/dataUrl
// info display 是 Electron Display 对象（结构复杂），用 z.unknown() 放宽约束
const takeScreenshotSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.object({
    type: z.enum(['screen', 'window']).describe('截图类型'),
    matchedWindowName: z.string().optional().describe('匹配到的窗口名（type=window 时存在）'),
    display: z.unknown().optional().describe('显示器信息（type=screen 时存在）'),
    filePath: z.string().describe('截图文件绝对路径'),
    fileName: z.string().describe('截图文件名'),
    dataUrl: z.string().optional().describe('DataURL（returnDataUrl=true 时存在）'),
  }),
});

// info D5: 截图错误输出 Schema — 缺少参数/未找到窗口/异常等
const takeScreenshotErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
});

// info D5: 截图输出 Schema — union 表达成功/失败二态
export const takeScreenshotOutputSchema = z.union([
  takeScreenshotSuccessSchema,
  takeScreenshotErrorSchema,
]);

// info D5: 截图输出类型
export type TakeScreenshotOutput = z.infer<typeof takeScreenshotOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isTakeScreenshotError(
  output: unknown,
): output is { status: 'error'; message: string } {
  if (typeof output !== 'object' || output === null) return false;
  return (
    'status' in output &&
    (output as { status: unknown }).status === 'error' &&
    'message' in output
  );
}

// info D5: 把 execute 返回值转为模型可见内容
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 details 让模型看到结构化截图信息
function takeScreenshotModelOutput(output: unknown): ToolModelOutput {
  if (isTakeScreenshotError(output)) {
    return { type: 'text', value: `截图失败: ${output.message}` };
  }
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

// info 将 DataURL 保存到缓存目录
export async function saveDataUrlToCache(
  dataUrl: string,
  fileName: string,
): Promise<string> {
  const img = nativeImage.createFromDataURL(dataUrl);
  const buf = img.toPNG();
  await fs.mkdir(CACHE_PATH, { recursive: true });
  const outPath = path.join(CACHE_PATH, fileName);
  await fs.writeFile(outPath, buf);
  return outPath;
}

// info 截图工具：全屏或指定窗口截图并保存到缓存目录
export const takeScreenshot: AnyAgentTool<TakeScreenshotParams> = {
  name: 'takeScreenshot',
  description:
    '全屏或指定窗口截图，并将图片保存到缓存目录（CACHE_PATH）。返回本地文件路径。',
  parameters,
  // info D5: 输出 schema 约束 — 让 provider 做结构化输出
  outputSchema: takeScreenshotOutputSchema,
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => takeScreenshotModelOutput(output),
  execute: async (params: TakeScreenshotParams) => {
    const {
      type,
      displayId,
      windowTitle,
      exactMatch,
      outputFileName,
      returnDataUrl,
    } = params;

    try {
      const effectiveType = type ?? 'screen';

      if (effectiveType === 'window') {
        const title = (windowTitle || '').trim();
        // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀
        if (!title) return toolError({ message: 'type=window 时必须提供 windowTitle' });

        const cursorPoint = screen.getCursorScreenPoint();
        const nearestDisplay = screen.getDisplayNearestPoint(cursorPoint);
        const display =
          typeof displayId === 'number'
            ? screen.getAllDisplays().find((d) => d.id === displayId) ||
              nearestDisplay
            : nearestDisplay;

        const maxW = clamp(
          Math.round(display.size.width * display.scaleFactor),
          800,
          3840,
        );
        const maxH = clamp(
          Math.round(display.size.height * display.scaleFactor),
          600,
          2160,
        );

        const sources = await desktopCapturer.getSources({
          types: ['window'],
          thumbnailSize: { width: maxW, height: maxH },
          fetchWindowIcons: false,
        });

        const wanted = title.toLowerCase();
        const match = sources.find((s) => {
          const name = (s.name || '').toLowerCase();
          return exactMatch ? name === wanted : name.includes(wanted);
        });

        if (!match) {
          const names = sources
            .slice(0, 20)
            .map((s) => s.name)
            .filter(Boolean);
          // info D5: 返回原始 error（不含前缀）
          return toolError({
            message: `未找到匹配窗口 "${title}"。可用窗口示例：${JSON.stringify(names)}`,
          });
        }

        const dataUrl = match.thumbnail.toDataURL();
        const fileName = outputFileName?.trim() || makeFileName('window');
        const filePath = await saveDataUrlToCache(dataUrl, fileName);

        // info D5: 返回 toolOk 包装（不再返回裸对象）
        return toolOk({
          summary: '窗口截图完成',
          details: {
            type: effectiveType,
            matchedWindowName: match.name,
            filePath,
            fileName,
            dataUrl: returnDataUrl ? dataUrl : undefined,
          },
        });
      }

      // info 截图窗口模块静态引用 main；按需加载避免工具模块把主入口带入单测依赖图
      const { getShotScreenImg } = await import('../../../routerWin/screenshot/win');
      const shot = await getShotScreenImg(displayId);
      const fileName = outputFileName?.trim() || makeFileName('screen');
      const filePath = await saveDataUrlToCache(shot.img, fileName);

      // info D5: 返回 toolOk 包装（不再返回裸对象）
      return toolOk({
        summary: '屏幕截图完成',
        details: {
          type: effectiveType,
          display: shot.display,
          filePath,
          fileName,
          dataUrl: returnDataUrl ? shot.img : undefined,
        },
      });
    } catch (error) {
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};
