// info mise tool spec 扩展选项构造（npm 生命周期脚本白名单）
// info 该选项随 tool spec 传递给 mise，由 mise 转换为 npm 的安装期构建白名单

/**
 * 为 npm 后端的 tool spec 追加生命周期脚本白名单选项。
 * - 白名单以 allow_builds=[...] 形式挂在 spec 的方括号内
 * - 作用域包名（@scope/pkg）需做 TOML Unicode 转义：mise 解析 option 前按 @ 切分 tool spec，
 *   字面 @ 会截断 spec
 * - spec 已带方括号选项（如 pipx extras）时，追加进同一括号内并以逗号分隔
 */
export function addNpmAllowBuildsOption(
  tool: string,
  packages?: readonly string[],
): string {
  if (!packages?.length) return tool;
  const allowBuilds = JSON.stringify(packages).replaceAll('@', '\\u0040');
  const option = `allow_builds=${allowBuilds}`;
  return tool.endsWith(']')
    ? `${tool.slice(0, -1)},${option}]`
    : `${tool}[${option}]`;
}
