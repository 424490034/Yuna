/**
 * 计划执行期命令写保护
 *
 * 口径：命令文本归一化后命中计划根即视为改写尝试；不做完整 shell 解析。
 */

/**
 * 归一化路径文本（统一斜杠，去空白）
 *
 * @param value 原文本
 * @returns 归一化文本
 */
function normalize(value: string): string {
  return value.trim().replace(/\\/g, '/').toLowerCase();
}

/**
 * 判断命令是否触碰受保护计划路径
 *
 * @param command shell 命令文本
 * @param roots 计划保护根
 * @returns 是否命中
 */
export function commandTouchesGuardedPath(
  command: string,
  roots: readonly string[] | undefined,
): boolean {
  if (!command.trim() || !roots || roots.length === 0) {
    return false;
  }
  const normalizedCommand = normalize(command);
  return roots.some((root) => {
    const normalizedRoot = normalize(root);
    return normalizedRoot.length > 0 && normalizedCommand.includes(normalizedRoot);
  });
}
