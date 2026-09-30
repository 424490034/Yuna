// info Fetch 内置 MCP Server
// info 提供 URL 抓取工具(html/markdown/txt/json),含 SSRF 防护与响应体大小限制

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import net from 'node:net';
import type { LookupFunction } from 'node:net';
import { request, Agent } from 'undici';
import { aiLogger } from '../../../../logger';
import {
  formatDroppedHeaders,
  sanitizeLatin1Headers,
} from '../../../../httpHeaderSafety';
import { getBuiltinMcpSettings } from '../builtinSettings';
import { validateUrlLiteral, resolveAndValidateHost } from './ssrfGuard';
import { htmlToMarkdown, htmlToText } from './htmlToText';

// info 默认 User-Agent(桌面浏览器)
const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// info 安全的请求头白名单(允许 x-* 自定义头;Host 由连接层按原始域名自动生成,不接受用户传入)
const SAFE_HEADER = /^(x-.+|content-type|accept|referer|user-agent)$/i;

// info fetch 工具公共参数 schema
const fetchSchema = {
  // info 目标 URL
  url: z.string().describe('目标 URL(仅 http/https,禁止内网/元数据地址)'),
  // info 自定义请求头(可选,仅允许安全头)
  headers: z.record(z.string(), z.string()).optional().describe('自定义请求头(仅允许 x-/content-type/accept 等安全头)'),
};

// info 过滤不安全的请求头
// info 头名走白名单；头值额外要求 Latin-1 可表示——底层 undici 遇到非 Latin-1
// 头值会在 Headers.set 直接抛 ByteString TypeError，该异常位于同步构造路径，
// 冒泡后会成为未捕获异常并中断主进程
function filterHeaders(headers?: Record<string, string>): Record<string, string> {
  const { headers: safe, dropped } = sanitizeLatin1Headers(headers);
  if (dropped.length > 0) {
    aiLogger.warn(
      `[BuiltinFetch] 已剔除含非 Latin-1 字符的请求头: ${formatDroppedHeaders(dropped)}`,
    );
  }
  if (!headers) {
    return { 'User-Agent': DEFAULT_USER_AGENT };
  }
  const filtered: Record<string, string> = { 'User-Agent': DEFAULT_USER_AGENT };
  for (const [key, value] of Object.entries(safe)) {
    if (SAFE_HEADER.test(key)) {
      filtered[key] = value;
    }
  }
  return filtered;
}

// info 单次抓取(返回响应文本,含 DNS 校验与响应体大小限制)
// info 采用 lookup 钉住已校验 IP 的方案:URL 保留原始域名,SNI/证书校验/Host 头自动正确(含 IPv6)
async function fetchUrl(
  url: string,
  headers?: Record<string, string>,
): Promise<string> {
  const settings = getBuiltinMcpSettings().fetch;
  // info SSRF 校验选项(随请求读取设置,开关修改后立即生效)
  const guardOptions = { allowPrivateNetwork: settings.allowPrivateNetwork };

  // info 字面量校验(协议/凭据/内网拦截)
  const parsed = validateUrlLiteral(url, guardOptions);

  // info 解析 DNS 并校验全部解析记录(任一内网即拒绝)
  const resolvedIp = await resolveAndValidateHost(parsed.hostname, guardOptions);

  // info 构造钉住 IP 的 lookup(防 DNS rebinding,连接与证书验证均使用原始域名)
  const family = net.isIP(resolvedIp) === 6 ? 6 : 4;
  const pinnedLookup: LookupFunction = (_hostname, lookupOptions, callback) => {
    if (lookupOptions.all) {
      callback(null, [{ address: resolvedIp, family }]);
      return;
    }
    callback(null, resolvedIp, family);
  };

  // info 请求级 dispatcher(lookup 绑定单次解析结果,无法跨请求复用,用后即关)
  const dispatcher = new Agent({
    connect: { timeout: 30_000, lookup: pinnedLookup },
  });

  try {
    const response = await request(parsed.toString(), {
      method: 'GET',
      headers: filterHeaders(headers),
      headersTimeout: settings.timeoutMs,
      bodyTimeout: settings.timeoutMs,
      dispatcher,
    });

    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw new Error(`HTTP 错误: ${response.statusCode}`);
    }

    // info 响应体大小限制(防 OOM)
    const contentLengthHeader = response.headers['content-length'];
    if (contentLengthHeader) {
      const length = Number.parseInt(String(contentLengthHeader), 10);
      if (!Number.isNaN(length) && length > settings.maxContentLength) {
        throw new Error(`响应体过大: ${length} > ${settings.maxContentLength}`);
      }
    }

    // info 读取响应体,累计字节防超限(无 content-length 时也生效)
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    for await (const chunk of response.body) {
      totalBytes += chunk.length;
      if (totalBytes > settings.maxContentLength) {
        throw new Error(`响应体超过限制: ${settings.maxContentLength}`);
      }
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks).toString('utf-8');
  } finally {
    // info 请求结束关闭 dispatcher,释放连接
    await dispatcher.close();
  }
}

// info 创建 Fetch server 实例
export function createFetchServer(): McpServer {
  const server = new McpServer(
    { name: 'fetch', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // info fetch_html:返回原始 HTML
  server.registerTool(
    'fetch_html',
    {
      description: '抓取网页并返回原始 HTML 内容',
      inputSchema: fetchSchema,
    },
    async (args) => {
      try {
        const html = await fetchUrl(args.url, args.headers);
        return { content: [{ type: 'text', text: html }] };
      } catch (err) {
        return errorResult(err, 'fetch_html');
      }
    },
  );

  // info fetch_markdown:返回正文 markdown(turndown 转换)
  server.registerTool(
    'fetch_markdown',
    {
      description: '抓取网页并返回正文 Markdown(readability 提取正文 + turndown 转换)',
      inputSchema: fetchSchema,
    },
    async (args) => {
      try {
        const html = await fetchUrl(args.url, args.headers);
        const markdown = htmlToMarkdown(html);
        return { content: [{ type: 'text', text: markdown }] };
      } catch (err) {
        return errorResult(err, 'fetch_markdown');
      }
    },
  );

  // info fetch_txt:返回纯文本(去所有标签)
  server.registerTool(
    'fetch_txt',
    {
      description: '抓取网页并返回纯文本(去除所有 HTML 标签)',
      inputSchema: fetchSchema,
    },
    async (args) => {
      try {
        const html = await fetchUrl(args.url, args.headers);
        const text = htmlToText(html);
        return { content: [{ type: 'text', text }] };
      } catch (err) {
        return errorResult(err, 'fetch_txt');
      }
    },
  );

  // info fetch_json:返回 JSON 文本
  server.registerTool(
    'fetch_json',
    {
      description: '抓取 JSON 接口并返回解析后的 JSON 文本',
      inputSchema: fetchSchema,
    },
    async (args) => {
      try {
        const body = await fetchUrl(args.url, args.headers);
        const json = JSON.parse(body);
        return { content: [{ type: 'text', text: JSON.stringify(json) }] };
      } catch (err) {
        return errorResult(err, 'fetch_json');
      }
    },
  );

  return server;
}

// info 错误统一处理(返回标准 CallToolResult)
function errorResult(err: unknown, tool: string): CallToolResult {
  const message = err instanceof Error ? err.message : String(err);
  aiLogger.error(`[Builtin:Fetch] ${tool} 失败: ${message}`);
  return { content: [{ type: 'text', text: message }], isError: true };
}

