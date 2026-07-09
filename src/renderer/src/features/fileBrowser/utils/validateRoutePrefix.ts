/**
 * routePrefix 安全校验工具
 * 校验路由前缀是否合法，防止路径遍历注入
 */

/**
 * 校验 routePrefix 是否为合法的路由前缀
 * 仅阻止明显的路径遍历和注入攻击，不限制合法字符
 * @param value 待校验值
 * @returns 是否为合法的 routePrefix
 */
export const isValidRoutePrefix = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length === 0) {
    return false;
  }
  // 禁止路径遍历
  if (value.includes('..') || value.includes('//')) {
    return false;
  }
  // 禁止危险控制字符
  if (/[\0\n\r]/.test(value)) {
    return false;
  }

  return true;
};
