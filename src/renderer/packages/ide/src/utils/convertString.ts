/** ide 独立页面 — 字符串工具：驼峰转连字符 */
export function convertString(str: string, startStr = ''): string {
  return `${startStr}${str.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()}`;
}
