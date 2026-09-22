/**
 * 终端链接点击打开助手（中立共享层，与 terminalXtermFactory 同目录）。
 * 职责：http(s) 链接统一在 yuna 内置浏览器中打开——
 *   - 浏览器未打开 → 打开窗口并以该 URL 新建初始 tab；
 *   - 浏览器已打开 → 直接新增 tab 进入；
 *   - 打开失败或非 http(s) 链接 → 回退 window.open 外部窗口。
 */

const isHttpLink = (uri: string): boolean => /^https?:\/\//i.test(uri);

/** 在 yuna 内置浏览器中打开终端链接，失败回退外部窗口 */
export async function openTerminalLinkInBuiltinBrowser(uri: string): Promise<void> {
  // 非 http(s) 链接（mailto/自定义协议等）不适合内置浏览器，直接外部窗口打开
  if (!isHttpLink(uri)) {
    window.open(uri, '_blank', 'noopener,noreferrer');
    return;
  }

  const shell = window.yunaShell;
  if (!shell) {
    window.open(uri, '_blank', 'noopener,noreferrer');
    return;
  }

  try {
    // browser:openWindow 支持 URL 参数：主进程按窗口状态决定初始 tab 或新增 tab
    const result = (await shell.invoke('browser:openWindow', uri)) as
      | { ok?: boolean }
      | null
      | undefined;
    if (result?.ok !== true) {
      // 窗口服务不可达/显式失败时回退外部窗口
      window.open(uri, '_blank', 'noopener,noreferrer');
    }
  } catch {
    // 传输异常回退外部窗口
    window.open(uri, '_blank', 'noopener,noreferrer');
  }
}
