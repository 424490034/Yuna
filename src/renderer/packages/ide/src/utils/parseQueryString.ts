/** ide 独立页面 — 查询字符串解析工具 */
export function parseQueryString(queryString: string) {
  // 去掉开头的问号
  if (queryString.startsWith('?')) {
    queryString = queryString.substring(1);
  }

  // 使用 URLSearchParams 解析查询字符串
  const params = new URLSearchParams(queryString);
  const result: { [name: string]: string } = {};

  // 将每个参数添加到结果对象中
  for (const [key, value] of params.entries()) {
    result[key] = value;
  }

  return result;
}
