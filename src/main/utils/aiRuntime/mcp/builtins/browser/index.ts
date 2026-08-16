// info 浏览器 MCP Server - 工具注册与请求路由
// info 通过依赖注入接收 IBrowserController 实现,避免直接依赖 Electron
// info 提供 open / execute / screenshot / snapshot / list_tabs / switch_tab / close_tab / reset / fetch 工具

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { aiLogger } from '../../../../logger';
import type { IBrowserController } from './types';
import {
  DEFAULT_MAX_CONTENT_CHARS,
  DEFAULT_NAVIGATION_TIMEOUT_MS,
} from './constants';
import { normalizeUrlInput, truncateContent } from './utils';
import { SNAPSHOT_SCRIPT } from './snapshotScript';

// info 工厂参数
export interface BrowserServerOptions {
  // info 注入的控制器实例(测试时可传 mock)
  controller: IBrowserController;
}

// info 创建 Browser server 实例
export function createBrowserServer(opts: BrowserServerOptions): McpServer {
  const controller = opts.controller;

  const server = new McpServer(
    { name: 'browser', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // info open:打开 URL,可选抓取内容
  server.registerTool(
    'open',
    {
      description:
        '导航到 URL,可选抓取页面内容(html/txt/markdown/json)。默认后台运行(不显示窗口)。' +
        '若指定 format 则返回 { tabId, content };否则返回 { currentUrl, title, tabId }。' +
        '需要并行抓取多个 URL 时设置 newTab=true。',
      inputSchema: {
        url: z.string().describe('目标 URL(支持自动补全协议/搜索词)'),
        format: z
          .enum(['html', 'txt', 'markdown', 'json'])
          .optional()
          .describe('返回内容的格式;不设置则仅返回 tabId'),
        selector: z
          .string()
          .optional()
          .describe('CSS 选择器,仅提取匹配元素的内容(需配合 format)'),
        maxChars: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe(`返回内容最大字符数(默认 ${DEFAULT_MAX_CONTENT_CHARS})`),
        timeout: z
          .number()
          .int()
          .min(100)
          .optional()
          .describe(`导航超时(ms,默认 ${DEFAULT_NAVIGATION_TIMEOUT_MS})`),
        privateMode: z
          .boolean()
          .optional()
          .describe('使用隐私模式(不持久化数据,默认 false)'),
        newTab: z
          .boolean()
          .optional()
          .describe('强制新开标签页(并行请求时必需,默认 false)'),
        showWindow: z
          .boolean()
          .optional()
          .describe(
            '显示浏览器窗口(默认 false,仅登录/CAPTCHA 等场景设为 true)',
          ),
      },
    },
    async (args) => {
      try {
        // info 规范化 URL(补全协议/搜索)
        const normalizedUrl = normalizeUrlInput(args.url);
        const result = await controller.open(normalizedUrl, {
          timeout: args.timeout,
          privateMode: args.privateMode,
          newTab: args.newTab,
          showWindow: args.showWindow,
          format: args.format,
          selector: args.selector,
          maxChars: args.maxChars,
        });

        // info 截断内容(若返回)
        const payload: Record<string, unknown> = {
          currentUrl: result.currentUrl,
          title: result.title,
          tabId: result.tabId,
        };
        if (result.content !== undefined) {
          payload.content = truncateContent(result.content, args.maxChars);
        }
        return {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        };
      } catch (err) {
        return errorResult(err, 'open');
      }
    },
  );

  // info execute:在页面上下文执行 JavaScript
  server.registerTool(
    'execute',
    {
      description:
        '在浏览器页面上下文执行 JavaScript 代码(通过 CDP Runtime.evaluate)。' +
        '用于读取 DOM、触发交互、调用页面 API。',
      inputSchema: {
        code: z.string().describe('要执行的 JavaScript 表达式/代码'),
        timeout: z
          .number()
          .int()
          .min(100)
          .optional()
          .describe('执行超时(ms,默认 5000)'),
        privateMode: z
          .boolean()
          .optional()
          .describe('在隐私窗口执行(默认 false)'),
        tabId: z
          .string()
          .optional()
          .describe('目标标签 ID(不指定则使用当前活跃标签)'),
      },
    },
    async (args) => {
      try {
        const value = await controller.execute(args.code, {
          timeout: args.timeout,
          privateMode: args.privateMode,
          tabId: args.tabId,
        });
        const text =
          value === null || value === undefined
            ? 'null'
            : JSON.stringify(value);
        return { content: [{ type: 'text', text }] };
      } catch (err) {
        return errorResult(err, 'execute');
      }
    },
  );

  // info screenshot:截取当前页面
  server.registerTool(
    'screenshot',
    {
      description: '截取当前页面的屏幕截图,返回 base64 编码的图像。',
      inputSchema: {
        fullPage: z
          .boolean()
          .optional()
          .describe('截取整页(默认 false,仅可视区域)'),
        format: z
          .enum(['png', 'jpeg'])
          .optional()
          .describe('图像格式(默认 png)'),
        quality: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('JPEG 质量(1-100,仅 jpeg)'),
        privateMode: z
          .boolean()
          .optional()
          .describe('截取隐私窗口(默认 false)'),
        tabId: z.string().optional().describe('目标标签 ID'),
      },
    },
    async (args) => {
      try {
        const result = await controller.screenshot({
          fullPage: args.fullPage,
          format: args.format,
          quality: args.quality,
          privateMode: args.privateMode,
          tabId: args.tabId,
        });
        // info 返回图像内容块(MCP image 类型)
        return {
          content: [
            {
              type: 'image' as const,
              data: result.data,
              mimeType: result.mimeType,
            },
          ],
        };
      } catch (err) {
        return errorResult(err, 'screenshot');
      }
    },
  );

  // info list_tabs:列出所有标签页
  server.registerTool(
    'list_tabs',
    {
      description: '列出浏览器窗口中所有打开的标签页。',
      inputSchema: {
        privateMode: z
          .boolean()
          .optional()
          .describe('列出隐私窗口的标签(默认 false)'),
      },
    },
    async (args) => {
      try {
        const tabs = await controller.listTabs(args.privateMode);
        return {
          content: [{ type: 'text', text: JSON.stringify(tabs, null, 2) }],
        };
      } catch (err) {
        return errorResult(err, 'list_tabs');
      }
    },
  );

  // info switch_tab:切换活跃标签
  server.registerTool(
    'switch_tab',
    {
      description: '切换当前活跃标签(后续操作的目标)。',
      inputSchema: {
        privateMode: z
          .boolean()
          .optional()
          .describe('目标窗口是否为隐私模式(默认 false)'),
        tabId: z.string().describe('要切换到的标签 ID'),
      },
    },
    async (args) => {
      try {
        await controller.switchTab(args.privateMode ?? false, args.tabId);
        return {
          content: [{ type: 'text', text: `已切换到标签: ${args.tabId}` }],
        };
      } catch (err) {
        return errorResult(err, 'switch_tab');
      }
    },
  );

  // info close_tab:关闭指定标签
  server.registerTool(
    'close_tab',
    {
      description: '关闭指定的标签页。',
      inputSchema: {
        privateMode: z
          .boolean()
          .optional()
          .describe('目标窗口是否为隐私模式(默认 false)'),
        tabId: z.string().describe('要关闭的标签 ID'),
      },
    },
    async (args) => {
      try {
        await controller.closeTab(args.privateMode ?? false, args.tabId);
        return {
          content: [{ type: 'text', text: `已关闭标签: ${args.tabId}` }],
        };
      } catch (err) {
        return errorResult(err, 'close_tab');
      }
    },
  );

  // info reset:重置浏览器状态
  server.registerTool(
    'reset',
    {
      description:
        '重置浏览器状态。不传参数:关闭所有窗口;仅传 privateMode:关闭指定模式窗口;' +
        '同时传 privateMode 和 tabId:仅关闭该标签。',
      inputSchema: {
        privateMode: z.boolean().optional().describe('目标窗口模式'),
        tabId: z
          .string()
          .optional()
          .describe('仅关闭此标签(需同时指定 privateMode)'),
      },
    },
    async (args) => {
      try {
        await controller.reset(args.privateMode, args.tabId);
        return { content: [{ type: 'text', text: '已重置浏览器状态' }] };
      } catch (err) {
        return errorResult(err, 'reset');
      }
    },
  );

  // info fetch:抓取 URL 内容(独立工具,等价于 open + format)
  server.registerTool(
    'fetch',
    {
      description:
        '抓取 URL 内容(html/txt/markdown/json),返回 { tabId, content }。' +
        '是 open 的便捷形式,适合纯抓取场景。',
      inputSchema: {
        url: z.string().describe('目标 URL'),
        format: z
          .enum(['html', 'txt', 'markdown', 'json'])
          .optional()
          .describe('返回内容的格式(默认 markdown)'),
        selector: z
          .string()
          .optional()
          .describe('CSS 选择器,仅提取匹配元素的内容'),
        maxChars: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe('返回内容最大字符数'),
        timeout: z.number().int().min(100).optional().describe('导航超时(ms)'),
        privateMode: z
          .boolean()
          .optional()
          .describe('使用隐私模式(默认 false)'),
        newTab: z.boolean().optional().describe('强制新开标签页(默认 false)'),
        showWindow: z
          .boolean()
          .optional()
          .describe('显示浏览器窗口(默认 false)'),
      },
    },
    async (args) => {
      try {
        const result = await controller.fetch(
          args.url,
          args.format ?? 'markdown',
          {
            timeout: args.timeout,
            privateMode: args.privateMode,
            newTab: args.newTab,
            showWindow: args.showWindow,
            selector: args.selector,
            maxChars: args.maxChars,
          },
        );
        const truncated = truncateContent(result.content, args.maxChars);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                { tabId: result.tabId, content: truncated },
                null,
                2,
              ),
            },
          ],
        };
      } catch (err) {
        return errorResult(err, 'fetch');
      }
    },
  );

  // info snapshot:获取页面 AI 友好文本快照(带编号引用的可交互元素)
  server.registerTool(
    'snapshot',
    {
      description:
        '获取当前页面 AI 友好的文本快照,可交互元素(链接/按钮/输入框等)带编号引用,比原始 HTML/markdown 更紧凑。' +
        '可用 selector 限定范围(如 "#search"、"#main"),默认整个页面;支持并行抓取不同标签页。',
      inputSchema: {
        selector: z
          .string()
          .optional()
          .describe('CSS 选择器,仅快照该区域(默认整个页面)'),
        maxChars: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe('返回内容最大字符数'),
        privateMode: z
          .boolean()
          .optional()
          .describe('目标隐私窗口(默认 false)'),
        tabId: z
          .string()
          .optional()
          .describe('目标标签 ID(不指定则使用当前活跃标签)'),
      },
    },
    async (args) => {
      try {
        // info 组装根元素表达式并注入快照脚本
        const rootExpr = args.selector
          ? `(document.querySelector(${JSON.stringify(args.selector)}) || document.body)`
          : 'document.body';
        const script = SNAPSHOT_SCRIPT.replace('ROOT_ELEMENT', rootExpr);
        const value = await controller.execute(script, {
          timeout: 10000,
          privateMode: args.privateMode,
          tabId: args.tabId,
        });
        const raw =
          typeof value === 'string' ? value : (JSON.stringify(value) ?? '');
        // info raw 必为字符串,truncateContent 对字符串原样收窄返回 string
        const content = truncateContent(raw, args.maxChars) as string;
        return { content: [{ type: 'text', text: content }] };
      } catch (err) {
        return errorResult(err, 'snapshot');
      }
    },
  );

  return server;
}

// info 错误统一处理(返回标准 CallToolResult)
function errorResult(err: unknown, tool: string): CallToolResult {
  const message = err instanceof Error ? err.message : String(err);
  aiLogger.error(`[Builtin:Browser] ${tool} 失败: ${message}`);
  return { content: [{ type: 'text', text: message }], isError: true };
}
