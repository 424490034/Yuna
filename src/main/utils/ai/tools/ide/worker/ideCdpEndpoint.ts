// info IDE 渲染进程的 CDP 入口解析：worker 从主进程注入的 userData 目录读取实际监听端口
// info Electron 开启远程调试后会在 <userData>/DevToolsActivePort 首行写入端口号

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** 调试端口文件名（Chromium 启用调试端口后自动写入） */
const DEVTOOLS_ACTIVE_PORT_FILE = 'DevToolsActivePort';

/** 回环主机名：调试端口仅监听本机回环地址 */
const LOOPBACK_HOST = '127.0.0.1';

/** 解析端口文本；非纯数字或超出 1..65535 时返回 null */
function parseDebugPort(text: string): number | null {
  if (!/^\d+$/.test(text)) {
    return null;
  }
  const port = Number.parseInt(text, 10);
  return port >= 1 && port <= 65535 ? port : null;
}

/** 读取 IDE 渲染进程的 CDP 入口 URL；不可用时返回 null（不抛错） */
export function resolveIdeCdpEndpoint(): string | null {
  try {
    const userDataDir = process.env.YUNA_USER_DATA_DIR;
    if (!userDataDir) {
      return null;
    }
    const file = path.join(userDataDir, DEVTOOLS_ACTIVE_PORT_FILE);
    if (!existsSync(file)) {
      return null;
    }
    // info 首行为端口号，第二行为 browser target 的 ws path（无需使用）
    const firstLine = readFileSync(file, 'utf8').split(/\r?\n/, 1)[0]?.trim() ?? '';
    const port = parseDebugPort(firstLine);
    return port === null ? null : `http://${LOOPBACK_HOST}:${port}`;
  } catch {
    return null;
  }
}

/** 在工具描述末尾追加 IDE 接管提示；端点不可用时原样返回 */
export function appendIdeCdpHint(description: string): string {
  const endpoint = resolveIdeCdpEndpoint();
  if (!endpoint) {
    return description;
  }
  return `${description}\n接管 IDE 渲染进程：可用 app="${endpoint}" 直接操作当前 IDE 窗口。`;
}
