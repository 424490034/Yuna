// info IDE 渲染进程接管提示：主进程按 <userData>/DevToolsActivePort 解析真实端口
// info 端点不可用（未开启远程调试）时原样返回描述，避免给模型不可达的端点

import { readDevToolsActivePort } from '../browser/aiBrowserFlag';

/** 在浏览器能力描述末尾追加 IDE 接管端点提示 */
export function appendIdeBrowserTargetHint(description: string): string {
  const port = readDevToolsActivePort();
  if (!port) {
    return description;
  }
  return `${description}\n接管 IDE 渲染进程：可用 app="http://127.0.0.1:${port}" 直接操作当前 IDE 窗口。`;
}
