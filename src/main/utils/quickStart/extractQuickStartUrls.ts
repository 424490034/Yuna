import { checkIsSupportedSchema } from '../aria2/utils';

/**
 * 从命令行参数中提取外部传入的下载链接
 *
 * Windows 下（含浏览器/其他软件）通常会以 argv 参数的形式把 magnet/http(s) 等链接传入。
 * 注意：argv 里可能包含 Electron 的开关参数（如 --allow-file-access-from-files），需要过滤掉。
 */
export function extractQuickStartUrlsFromArgv(argv: string[]): string[] {
  const result: string[] = [];

  const pushUnique = (url: string) => {
    if (!result.includes(url)) {
      result.push(url);
    }
  };

  argv.forEach((raw) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      return;
    }

    // 过滤常见的命令行开关
    if (trimmed.startsWith('--')) {
      return;
    }

    // 去掉两侧引号（某些应用会把 URL 用引号包起来）
    const unquoted =
      (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'"))
        ? trimmed.slice(1, -1)
        : trimmed;

    const lower = unquoted.toLowerCase();
    if (!checkIsSupportedSchema(lower)) {
      return;
    }

    // 尝试处理百分号编码（部分软件会把 magnet 链接进行编码）
    if (unquoted.includes('%')) {
      try {
        pushUnique(decodeURIComponent(unquoted));
        return;
      } catch {
        // 解码失败则按原样处理
      }
    }

    pushUnique(unquoted);
  });

  return result;
}
