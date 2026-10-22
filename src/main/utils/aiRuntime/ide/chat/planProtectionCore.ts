/**
 * 计划读取保护（压缩保护匹配器）
 *
 * 口径：
 * - 计划模式下代理会反复读取计划文件；压缩/裁剪时**不得**把这些读取结果裁掉，
 *   否则代理会丢失当前计划（与技能读取保护同款思路）；
 * - 匹配同时覆盖规范别名（`local://PLAN.md`）与会话当前计划路径；
 * - 计划路径按匹配时求值，批准后立即生效。
 */

/** 计划规范别名 */
export const LOCAL_PLAN_ALIAS = 'local://PLAN.md';

/**
 * 归一化内部 URL（忽略 `local:/` 与 `local://` 拼写差异）
 *
 * @param url 内部 URL
 * @returns 归一化结果
 */
export function normalizeInternalUrl(url: string): string {
  return url.trim().replace(/^([a-z][a-z0-9+.-]*):\/*/i, '$1://');
}

/**
 * 判定一次读取是否指向计划文件
 *
 * @param readPath 读取路径（可能带选择器 `:1-50` / `:raw`）
 * @param planTarget 计划路径
 * @returns 是否命中
 */
export function readTargetsPlan(readPath: string, planTarget: string): boolean {
  const read = normalizeInternalUrl(readPath);
  const target = normalizeInternalUrl(planTarget);
  return read === target || read.startsWith(`${target}:`);
}

/**
 * 创建计划读取保护匹配器
 *
 * @param getPlanReferencePath 计划路径取值器（批准后即时生效）
 * @returns 匹配器：命中时返回 true（受保护，不参与裁剪）
 */
export function createPlanReadMatcher(
  getPlanReferencePath: () => string,
): (readPath: string) => boolean {
  return (readPath: string): boolean => {
    if (!readPath) {
      return false;
    }
    if (readTargetsPlan(readPath, LOCAL_PLAN_ALIAS)) {
      return true;
    }
    const planPath = getPlanReferencePath();
    return planPath.length > 0 && readTargetsPlan(readPath, planPath);
  };
}
