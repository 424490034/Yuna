/**
 * msysPathCore — MSYS 盘符路径归一纯核心。
 *
 * Windows 上的 POSIX shell 接受 `/c/x`、`/mnt/c/x` 形式的盘符别名。
 * TS 侧做同路径比较或越界判定时若不识别这些形式，会把同一目录判成两个路径
 *（`path.resolve('/c/x')` 会落到当前盘符下）。本模块把它们统一成 `C:/x`。
 */

/**
 * 把 MSYS 盘符别名归一为 `盘符:/路径` 形式。
 * - `/c/x/y`、`/mnt/c/x/y` → `C:/x/y`
 * - `/c`、`/mnt/c` → `C:/`
 * - 盘符大小写统一为大写，路径分隔符统一为正斜杠
 * 非 win32 平台、非盘符别名（如 `/cd/x`、`C:\a`、`/mnt`）返回 null，
 * 调用方保持原值（即直通）。
 * @param value 待归一的路径
 * @param platform 目标平台（默认当前进程平台，便于测试注入）
 */
export function normalizeMsysDrivePath(
  value: string,
  platform: NodeJS.Platform = process.platform,
): string | null {
  if (platform !== 'win32' || !value.startsWith('/')) {
    return null;
  }
  let rest = value.slice(1);
  // info `/mnt/` 前缀大小写不敏感（`/MNT/c/x` 同样是盘符别名）
  if (rest.slice(0, 4).toLowerCase() === 'mnt/') {
    rest = rest.slice(4);
  }
  const letter = rest[0];
  if (!letter || !/[A-Za-z]/.test(letter)) {
    return null;
  }
  const tail = rest.slice(1);
  // info 盘符后只能是路径分隔符或结束，`/cd/x` 不算别名
  if (tail.length > 0 && !tail.startsWith('/')) {
    return null;
  }
  // info 跳过盘符后的连续斜杠，保留尾部其余内容（含结尾斜杠）
  const trimmed = tail.replace(/^\/+/, '');
  return `${letter.toUpperCase()}:/${trimmed}`;
}
