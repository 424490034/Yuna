// info 本地模型网关文本复制：优先主进程剪贴板，回退浏览器 API

// info 复制文本到剪贴板
export async function copyLocalGatewayText(text: string): Promise<boolean> {
  try {
    const shell = window.yunaShell;
    if (shell) {
      const result = (await shell.invoke('clipboard:writeText', text)) as
        | { ok?: boolean }
        | undefined;
      if (!result || result.ok !== false) return true;
    }
  } catch {
    // info 主进程剪贴板不可用时回退浏览器 API
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
