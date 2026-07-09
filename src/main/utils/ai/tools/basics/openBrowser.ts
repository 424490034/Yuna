import * as z from 'zod';
import { openInBrowser } from '../../../windowOrder';
import type { AnyAgentTool } from '../_shared/toolTypes';

// info openBrowser 输入参数：支持单个 URL 或批量 URL 打开
const parameters = z.object({
  url: z.string().describe('需要打开的完整 URL 地址，例如 "https://www.example.com"（单个模式）').optional(),
  urls: z.array(z.string()).describe('需要打开的完整 URL 地址列表（批量模式）').optional(),
});

// info openBrowser 工具参数类型
type OpenBrowserParams = {
  url?: string;
  urls?: string[];
};

// info 批量打开结果
type OpenBrowserResultItem = {
  url: string;
  ok: boolean;
  error?: string;
};

// info 打开浏览器工具：调用系统默认浏览器打开指定 URL
export const openBrowser: AnyAgentTool<OpenBrowserParams> = {
  name: 'openBrowser',
  description:
    '调用系统默认的网页浏览器打开指定的 URL 链接。这是一个用户交互工具，主要用于：1. **展示结果**：向用户展示生成的网页、预览部署的应用；2. **提供参考**：打开在线文档、API 参考手册或教程；3. **引导访问**：引导用户访问特定的门户网站或资源。此操作会在用户的桌面上打开一个新的浏览器标签页或窗口，请确保 URL 的有效性。',
  parameters,
  execute: async (params: OpenBrowserParams) => {
    const { url, urls } = params;

    try {
      // info 运行时验证：确保提供 url 或 urls
      if (
        (!Array.isArray(urls) || urls.length === 0) &&
        typeof url !== 'string'
      ) {
        return '打开浏览器失败: 缺少 url';
      }

      // info 批量打开
      if (Array.isArray(urls) && urls.length > 0) {
        const results: OpenBrowserResultItem[] = [];
        for (const itemUrl of urls) {
          try {
            await openInBrowser(itemUrl);
            results.push({ url: itemUrl, ok: true });
          } catch (e) {
            results.push({
              url: itemUrl,
              ok: false,
              error: e instanceof Error ? e.message : String(e),
            });
          }
        }

        const successCount = results.filter((r) => r.ok).length;
        return JSON.stringify(
          {
            total: results.length,
            successCount,
            failCount: results.length - successCount,
            results,
          },
          null,
          2,
        );
      }

      // info 单个打开
      if (typeof url !== 'string') {
        return '打开浏览器失败: 缺少 url';
      }
      await openInBrowser(url);
      return `已在浏览器中打开: ${url}`;
    } catch (error) {
      return `打开浏览器失败: ${String(error)}`;
    }
  },
};
