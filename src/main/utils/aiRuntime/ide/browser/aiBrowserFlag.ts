// info AI 浏览器（Playwright over CDP）启动开关
// info Chromium 的 --remote-debugging-port 必须在 app ready 前设置：端口传 0 由 OS 随机分配，
// info 启动后从 <userData>/DevToolsActivePort 读取实际端口（Chromium 启用调试端口时自动写入，首行为端口号）
// info 仅监听 127.0.0.1，外部网络不可达；如需禁用（企业合规等场景）设置环境变量 YUNA_AI_BROWSER=0

import { app } from "electron";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/** 判定本次启动是否启用 AI 浏览器自动化（环境变量 YUNA_AI_BROWSER=0 时禁用） */
export function isAiBrowserEnabledForThisLaunch(): boolean {
  return process.env.YUNA_AI_BROWSER !== "0";
}

/**
 * 在 app ready 前注入 Chromium 命令行开关（ready 后设置不再生效）
 * @returns 本次启动是否启用了调试端口
 */
export function applyAiBrowserStartupSwitches(): boolean {
  // info 反指纹基线：抑制 AutomationControlled/webdriver 信号（对所有 Chromium 会话生效）
  app.commandLine.appendSwitch("disable-blink-features", "AutomationControlled");
  if (!isAiBrowserEnabledForThisLaunch()) {
    return false;
  }
  // info 模型自主调试会话（start:debug / start:debug:ide）经命令行注入固定 CDP 端口，
  // info 此处不得覆盖为随机端口，否则自主调试 SOP 的 CDP 驱动无法连接渲染进程
  const isDebugSession = Boolean(process.env.YUNA_DEBUG_CDP_PORT);
  if (!isDebugSession) {
    app.commandLine.appendSwitch("remote-debugging-port", "0");
  }
  // info 下载扩展的 WebSocket Origin 为 chrome-extension://<id>，Chromium 只支持精确 origin 或 *；
  // info 调试端口仅监听 127.0.0.1，放开 origin 以允许本地扩展通过 CDP 接管下载
  app.commandLine.appendSwitch("remote-allow-origins", "*");
  return true;
}

/**
 * 读取 <userData>/DevToolsActivePort 中 Chromium 实际监听的调试端口
 * @returns 端口号；文件不存在或内容非法时返回 null
 */
export function readDevToolsActivePort(): number | null {
  try {
    const p = path.join(app.getPath("userData"), "DevToolsActivePort");
    if (!existsSync(p)) {
      return null;
    }
    const raw = readFileSync(p, "utf8");
    // info 首行为端口号，第二行是 browser target 的 ws path（不使用）
    const firstLine = raw.split(/\r?\n/, 1)[0]?.trim();
    const port = firstLine ? Number.parseInt(firstLine, 10) : NaN;
    return Number.isFinite(port) && port > 0 ? port : null;
  } catch {
    return null;
  }
}
