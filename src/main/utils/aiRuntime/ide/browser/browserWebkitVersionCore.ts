// info WebKit 版本工具：归一化与数字段比较，不依赖网络或安装状态

/** 归一化版本号：去掉首尾空白与前缀 v */
export function normalizeWebkitVersion(value: string): string {
  return value.trim().replace(/^[vV]/, '');
}

/** 比较两个版本号，返回负数/零/正数表示左小于/等于/大于右 */
export function compareWebkitVersions(left: string, right: string): number {
  /** 左版本核心段与预发布段 */
  const leftParts = normalizeWebkitVersion(left).split('-');
  /** 右版本核心段与预发布段 */
  const rightParts = normalizeWebkitVersion(right).split('-');
  /** 左版本数字段 */
  const leftNumbers = leftParts[0].split('.').map((item) => Number.parseInt(item, 10) || 0);
  /** 右版本数字段 */
  const rightNumbers = rightParts[0].split('.').map((item) => Number.parseInt(item, 10) || 0);
  /** 数字段最大长度 */
  const length = Math.max(leftNumbers.length, rightNumbers.length);
  for (let index = 0; index < length; index += 1) {
    /** 当前位差异 */
    const diff = (leftNumbers[index] ?? 0) - (rightNumbers[index] ?? 0);
    if (diff !== 0) {
      return diff > 0 ? 1 : -1;
    }
  }
  /** 左预发布标签 */
  const leftPre = leftParts[1];
  /** 右预发布标签 */
  const rightPre = rightParts[1];
  if (leftPre === rightPre) {
    return 0;
  }
  if (leftPre === undefined) {
    return 1;
  }
  if (rightPre === undefined) {
    return -1;
  }
  return leftPre > rightPre ? 1 : -1;
}
