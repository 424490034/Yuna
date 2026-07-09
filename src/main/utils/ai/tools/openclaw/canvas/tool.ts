import * as z from 'zod';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { BrowserWindow, session } from 'electron';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import { ensureOpenClawWritableDir } from '../utils/userData';
import { toFileRefText } from '../utils/fileRef';
import {
  ensureUrlAllowed,
  waitForLoad,
} from '../../../../ai/tools/basics/browserAutomation/shared';

/**
 * Canvas 会话状态
 */
type CanvasSession = {
  /**
   * 画布 id
   */
  id: string;
  /**
   * Electron session partition
   */
  partition: string;
  /**
   * 浏览器窗口
   */
  win: BrowserWindow;
  /**
   * 是否允许访问内网
   */
  allowPrivateNetwork: boolean;
};

/**
 * Canvas 会话存储
 */
const canvasSessions = new Map<string, CanvasSession>();

/**
 * Canvas 输出目录（userData/openclaw-tools/canvas）
 */
const OPENCLAW_CANVAS_SUBDIR = 'openclaw-tools/canvas';

/**
 * Canvas 工具参数 Schema
 */
export const canvasSchema = z.object({
  action: z
    .enum(['present', 'hide', 'navigate', 'eval', 'snapshot', 'a2ui_push', 'a2ui_reset'])
    .describe('操作类型'),
  canvasId: z.string().describe('present 返回的 canvasId').optional(),
  url: z.string().describe('要渲染的 URL（http/https）').optional(),
  target: z.string().describe('对齐字段：present/navigate 的 URL 别名').optional(),
  html: z.string().describe('直接渲染 HTML（与 url 二选一，优先 html）').optional(),
  markdown: z.string().describe('直接渲染 Markdown（与 url 二选一，优先 markdown）').optional(),
  x: z.number().describe('present 位置 x').optional(),
  y: z.number().describe('present 位置 y').optional(),
  visible: z.boolean().default(false).describe('是否显示窗口（默认隐藏）'),
  width: z.number().default(1200).describe('窗口宽度'),
  height: z.number().default(800).describe('窗口高度'),
  waitUntil: z.enum(['dom-ready', 'load']).default('dom-ready').describe('等待时机'),
  timeoutMs: z.number().default(30000).describe('超时（毫秒）'),
  extraWaitMs: z.number().default(500).describe('额外等待（毫秒）'),
  allowPrivateNetwork: z.boolean().default(false).describe('是否允许访问内网'),
  javaScript: z.string().describe('eval 执行的 JS').optional(),
  outputFormat: z.enum(['png', 'jpg', 'jpeg']).default('png').describe('snapshot 输出格式'),
  maxWidth: z.number().describe('snapshot 最大宽度（当前忽略）').optional(),
  quality: z.number().describe('jpeg 质量（当前忽略）').optional(),
  delayMs: z.number().describe('snapshot 延迟（毫秒）').optional(),
  jsonl: z.string().describe('A2UI jsonl 内容').optional(),
  jsonlPath: z.string().describe('A2UI jsonl 文件路径（当前不支持读取任意路径）').optional(),
});

/**
 * Canvas 工具参数类型
 */
export type CanvasToolParams = z.infer<typeof canvasSchema>;

/**
 * 获取会话并校验窗口状态
 * @param canvasId 画布 ID
 * @returns Canvas 会话
 */
function getCanvasSessionOrThrow(canvasId: string): CanvasSession {
  const s = canvasSessions.get(canvasId);
  if (!s) {
    throw new Error(`未找到 canvasId=${canvasId}`);
  }
  if (s.win.isDestroyed()) {
    canvasSessions.delete(canvasId);
    throw new Error(`canvasId=${canvasId} 对应窗口已销毁`);
  }
  return s;
}

/**
 * 将 Markdown 包装为 HTML
 * @param markdown Markdown 内容
 * @returns HTML 字符串
 */
function markdownToHtml(markdown: string): string {
  const escaped = markdown
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<!doctype html><html><head><meta charset="utf-8" /><title>Canvas</title></head><body><pre style="white-space: pre-wrap; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;">${escaped}</pre></body></html>`;
}

/**
 * 生成可加载的 data:text/html URL
 * @param html HTML 内容
 * @returns data URL
 */
function toHtmlDataUrl(html: string): string {
  const encoded = encodeURIComponent(html);
  return `data:text/html;charset=utf-8,${encoded}`;
}

/**
 * 根据输入构建要加载的 URL
 * @param params 输入参数
 * @returns 目标 URL
 */
async function resolveTargetUrl(params: {
  url?: string;
  target?: string;
  html?: string;
  markdown?: string;
  allowPrivateNetwork: boolean;
}): Promise<string> {
  const html = typeof params.html === 'string' ? params.html.trim() : '';
  if (html) {
    return toHtmlDataUrl(html);
  }
  const markdown =
    typeof params.markdown === 'string' ? params.markdown.trim() : '';
  if (markdown) {
    return toHtmlDataUrl(markdownToHtml(markdown));
  }
  const url =
    typeof params.url === 'string' && params.url.trim()
      ? params.url.trim()
      : typeof params.target === 'string'
        ? params.target.trim()
        : '';
  if (!url) {
    throw new Error('url/html/markdown 至少需要一个');
  }
  const parsed = await ensureUrlAllowed(url, params.allowPrivateNetwork);
  return parsed.toString();
}

/**
 * 将 A2UI jsonl 转换为 HTML
 * @param jsonl JSONL 内容
 * @returns HTML 字符串
 */
function toA2uiHtml(jsonl: string): string {
  const escaped = jsonl
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<!doctype html><html><head><meta charset="utf-8" /><title>A2UI</title></head><body><pre style="white-space: pre-wrap; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;">${escaped}</pre></body></html>`;
}

/**
 * OpenClaw Canvas 工具
 * 渲染 URL/HTML/Markdown 到一个可截图的画布窗口，并输出快照图片
 */
export const openclawCanvasTool: AnyAgentTool<CanvasToolParams> = {
  name: 'openclawCanvas',
  description:
    'OpenClaw Canvas：渲染 URL/HTML/Markdown 到一个可截图的画布窗口，并输出快照图片。',
  parameters: canvasSchema,
  execute: async (params: CanvasToolParams) => {
    const action = params.action;
    const waitUntil: 'dom-ready' | 'load' =
      params.waitUntil === 'load' ? 'load' : 'dom-ready';
    const timeoutMs =
      typeof params.timeoutMs === 'number' && Number.isFinite(params.timeoutMs)
        ? Math.max(1, Math.floor(params.timeoutMs))
        : 30000;
    const extraWaitMs =
      typeof params.extraWaitMs === 'number' && Number.isFinite(params.extraWaitMs)
        ? Math.max(0, Math.floor(params.extraWaitMs))
        : 500;

    if (action === 'present') {
      const id = randomUUID();
      const partition = `openclaw-canvas-${id}`;
      const ses = session.fromPartition(partition);

      const win = new BrowserWindow({
        width: params.width,
        height: params.height,
        show: params.visible,
        webPreferences: {
          session: ses,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });

      const s: CanvasSession = {
        id,
        partition,
        win,
        allowPrivateNetwork: params.allowPrivateNetwork,
      };
      canvasSessions.set(id, s);

      const targetUrl = await resolveTargetUrl({
        url: params.url,
        target: params.target,
        html: params.html,
        markdown: params.markdown,
        allowPrivateNetwork: s.allowPrivateNetwork,
      });
      if (typeof params.x === 'number' && typeof params.y === 'number') {
        try {
          s.win.setPosition(Math.floor(params.x), Math.floor(params.y));
        } catch {
          void 0;
        }
      }
      void s.win.webContents.loadURL(targetUrl);
      await waitForLoad(s.win, waitUntil, timeoutMs);
      if (extraWaitMs > 0) {
        await new Promise((r) => setTimeout(r, extraWaitMs));
      }

      return {
        ok: true,
        canvasId: id,
        url: s.win.webContents.getURL(),
        title: s.win.getTitle(),
      };
    }

    if (action === 'hide') {
      const canvasId = (params.canvasId ?? '').trim();
      if (!canvasId) {
        throw new Error('canvasId required');
      }
      const s = getCanvasSessionOrThrow(canvasId);
      try {
        s.win.hide();
      } catch {
        void 0;
      }
      return { ok: true, action, canvasId };
    }

    if (action === 'navigate') {
      const canvasId = (params.canvasId ?? '').trim();
      if (!canvasId) {
        throw new Error('canvasId required');
      }
      const s = getCanvasSessionOrThrow(canvasId);
      const targetUrl = await resolveTargetUrl({
        url: params.url,
        target: params.target,
        html: params.html,
        markdown: params.markdown,
        allowPrivateNetwork: s.allowPrivateNetwork,
      });
      void s.win.webContents.loadURL(targetUrl);
      await waitForLoad(s.win, waitUntil, timeoutMs);
      if (extraWaitMs > 0) {
        await new Promise((r) => setTimeout(r, extraWaitMs));
      }
      return {
        ok: true,
        action,
        canvasId,
        url: s.win.webContents.getURL(),
        title: s.win.getTitle(),
      };
    }

    if (action === 'eval') {
      const canvasId = (params.canvasId ?? '').trim();
      if (!canvasId) {
        throw new Error('canvasId required');
      }
      const s = getCanvasSessionOrThrow(canvasId);
      const javaScript =
        typeof params.javaScript === 'string' ? params.javaScript.trim() : '';
      if (!javaScript) {
        throw new Error('javaScript required');
      }
      const result = (await s.win.webContents.executeJavaScript(
        javaScript,
        true,
      )) as unknown;
      return {
        ok: true,
        action,
        canvasId,
        result,
      };
    }

    if (action === 'snapshot') {
      const canvasId = (params.canvasId ?? '').trim();
      if (!canvasId) {
        throw new Error('canvasId required');
      }
      const s = getCanvasSessionOrThrow(canvasId);
      const delayMs =
        typeof params.delayMs === 'number' && Number.isFinite(params.delayMs)
          ? params.delayMs
          : 0;
      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
      const image = await s.win.webContents.capturePage();

      const outputDir = await ensureOpenClawWritableDir({
        subdir: OPENCLAW_CANVAS_SUBDIR,
      });
      const ext =
        params.outputFormat === 'jpeg' || params.outputFormat === 'jpg'
          ? 'jpg'
          : 'png';
      const outputPath = path.join(outputDir, `canvas-${Date.now()}.${ext}`);
      const buf = ext === 'jpg' ? image.toJPEG(90) : image.toPNG();
      await fs.writeFile(outputPath, buf);

      return {
        ok: true,
        action,
        canvasId,
        url: s.win.webContents.getURL(),
        file: toFileRefText({ absolutePath: outputPath, kind: 'MEDIA' }),
      };
    }

    if (action === 'a2ui_push') {
      const canvasId = (params.canvasId ?? '').trim();
      if (!canvasId) {
        throw new Error('canvasId required');
      }
      const s = getCanvasSessionOrThrow(canvasId);
      let jsonl = typeof params.jsonl === 'string' ? params.jsonl.trim() : '';
      if (!jsonl) {
        const jsonlPath =
          typeof params.jsonlPath === 'string' ? params.jsonlPath.trim() : '';
        if (jsonlPath) {
          const outputDir = await ensureOpenClawWritableDir({
            subdir: OPENCLAW_CANVAS_SUBDIR,
          });
          const resolved = path.resolve(jsonlPath);
          const base = path.resolve(outputDir);
          const allowed =
            resolved === base || resolved.startsWith(base + path.sep);
          if (!allowed) {
            throw new Error(`不允许读取该 jsonlPath: ${resolved}`);
          }
          jsonl = (await fs.readFile(resolved, 'utf-8')).trim();
        }
      }
      if (!jsonl) {
        return {
          ok: false,
          action,
          error: 'jsonl required',
          unsupported: true,
        };
      }
      const targetUrl = toHtmlDataUrl(toA2uiHtml(jsonl));
      void s.win.webContents.loadURL(targetUrl);
      await waitForLoad(s.win, waitUntil, timeoutMs);
      if (extraWaitMs > 0) {
        await new Promise((r) => setTimeout(r, extraWaitMs));
      }
      return { ok: true, action, canvasId };
    }

    if (action === 'a2ui_reset') {
      const canvasId = (params.canvasId ?? '').trim();
      if (!canvasId) {
        throw new Error('canvasId required');
      }
      const s = getCanvasSessionOrThrow(canvasId);
      const targetUrl = toHtmlDataUrl(
        '<!doctype html><html><head><meta charset="utf-8" /><title>Canvas</title></head><body></body></html>',
      );
      void s.win.webContents.loadURL(targetUrl);
      await waitForLoad(s.win, waitUntil, timeoutMs);
      if (extraWaitMs > 0) {
        await new Promise((r) => setTimeout(r, extraWaitMs));
      }
      return { ok: true, action, canvasId };
    }

    return { ok: false, action, error: '未知 action' };
  },
};
