// info MCP 协议安装处理（URL scheme）
// info 拦截 yuna://mcp/install?servers=<base64> 链接并通知前端

import { app, BrowserWindow } from 'electron';
import { aiLogger as log } from '../../logger';

// info 协议安装支持的 scheme
const MCP_PROTOCOL_SCHEMES = ['yuna'];

// info 待处理的协议 URL 队列（窗口未就绪时缓存）
const pendingMcpUrls: string[] = [];

/**
 * info 初始化 MCP 协议安装监听
 *
 * 说明：
 * - macOS 通过 open-url 事件接收
 * - Windows 通过 second-instance argv 接收（在 main.ts 中调用 handleMcpArgv）
 * - 注册自定义协议为默认客户端
 */
export function initMcpProtocolHandler(): void {
  // info 注册协议
  MCP_PROTOCOL_SCHEMES.forEach((scheme) => {
    app.setAsDefaultProtocolClient(scheme);
  });

  // info macOS 协议唤起
  app.on('open-url', (event, url) => {
    if (isMcpProtocolUrl(url)) {
      event.preventDefault();
      pushPendingMcpUrl(url);
    }
  });
}

/**
 * info 判断是否为 MCP 协议 URL
 */
export function isMcpProtocolUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return MCP_PROTOCOL_SCHEMES.some(
    (scheme) =>
      lower.startsWith(`${scheme}://mcp/install`) ||
      lower.startsWith(`${scheme}://mcp/install?`),
  );
}

/**
 * info 从 argv 中提取 MCP 协议 URL
 *
 * Windows 下浏览器点击链接会以 argv 形式传入
 */
export function extractMcpUrlsFromArgv(argv: string[]): string[] {
  const result: string[] = [];

  argv.forEach((raw) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('--')) {
      return;
    }

    // info 去掉引号包裹
    const unquoted =
      (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'"))
        ? trimmed.slice(1, -1)
        : trimmed;

    if (isMcpProtocolUrl(unquoted)) {
      // info 尝试解码百分号编码
      if (unquoted.includes('%')) {
        try {
          result.push(decodeURIComponent(unquoted));
          return;
        } catch {
          // 解码失败按原样处理
        }
      }
      result.push(unquoted);
    }
  });

  return result;
}

/**
 * info 处理 MCP 协议 URL
 *
 * 解析 base64 编码的 servers JSON，通过 IPC 事件推送到前端
 */
export async function handleMcpProtocolUrls(
  urls: string[],
  mainWindow: BrowserWindow | null,
): Promise<boolean> {
  if (urls.length === 0) {
    return false;
  }

  log.info('[McpProtocol] 收到协议安装链接', { count: urls.length });

  for (const url of urls) {
    try {
      const payload = parseMcpInstallUrl(url);
      if (!payload) {
        log.warn('[McpProtocol] 无法解析协议 URL', { url: url.slice(0, 120) });
        continue;
      }

      log.info('[McpProtocol] 解析成功，准备推送到前端', {
        serverCount: payload.length,
      });

      // info 推送到前端
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('mcp:protocol-install', payload);

        // info 聚焦窗口
        if (!mainWindow.isVisible()) {
          mainWindow.show();
        }
        if (mainWindow.isMinimized()) {
          mainWindow.restore();
        }
        mainWindow.focus();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log.warn('[McpProtocol] 处理失败:', message);
    }
  }

  return true;
}

/**
 * info 处理 argv 中的 MCP 协议链接
 */
export async function handleMcpArgv(
  argv: string[],
  mainWindow: BrowserWindow | null,
): Promise<boolean> {
  const urls = extractMcpUrlsFromArgv(argv);
  return handleMcpProtocolUrls(urls, mainWindow);
}

/**
 * info 在主窗口就绪后，处理缓存的协议 URL
 */
export async function flushPendingMcpUrls(
  mainWindow: BrowserWindow | null,
): Promise<void> {
  if (pendingMcpUrls.length === 0) {
    return;
  }
  const urls = pendingMcpUrls.splice(0, pendingMcpUrls.length);
  await handleMcpProtocolUrls(urls, mainWindow);
}

/**
 * info 解析 yuna://mcp/install?servers=<base64> URL
 *
 * 支持格式：
 * - { mcpServers: { name: {...config} } }
 * - [{ name, ...config }, ...]
 * - { name, ...config }（单个 server）
 *
 * 返回统一的 server 配置数组
 */
function parseMcpInstallUrl(
  url: string,
): Array<Record<string, unknown>> | null {
  try {
    const parsed = new URL(url);
    const serversParam = parsed.searchParams.get('servers');

    if (!serversParam) {
      log.warn('[McpProtocol] URL 缺少 servers 参数');
      return null;
    }

    // info base64 解码 → JSON 解析
    const jsonStr = Buffer.from(serversParam, 'base64').toString('utf-8');
    const data = JSON.parse(jsonStr);

    // info 格式 1: { mcpServers: { name: {...} } }
    if (
      data &&
      typeof data === 'object' &&
      'mcpServers' in data &&
      data.mcpServers &&
      typeof data.mcpServers === 'object'
    ) {
      return Object.entries(data.mcpServers).map(([name, config]) => ({
        name,
        ...(config as Record<string, unknown>),
      }));
    }

    // info 格式 2: 数组 [{ name, ...config }, ...]
    if (Array.isArray(data)) {
      return data.filter(
        (item) => item && typeof item === 'object' && 'name' in item,
      );
    }

    // info 格式 3: 单个 server { name, ...config }
    if (data && typeof data === 'object' && 'name' in data) {
      return [data];
    }

    log.warn('[McpProtocol] servers JSON 格式不识别');
    return null;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn('[McpProtocol] URL 解析异常:', message);
    return null;
  }
}

/**
 * info 缓存协议 URL（窗口未就绪时）
 */
function pushPendingMcpUrl(url: string): void {
  if (!pendingMcpUrls.includes(url)) {
    pendingMcpUrls.push(url);
  }
}
