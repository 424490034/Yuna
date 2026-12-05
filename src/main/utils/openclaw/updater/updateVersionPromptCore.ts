// 自动更新版本提示核心：纯函数比较当前版本与远端版本，决定是否提示更新
// 说明：仅用于控制“是否提示/状态”，不参与下载与安装流程

// 严格 semver 正则：可选 v 前缀、三段版本、可选预发布与构建元数据
const SEMVER_RE =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

// 版本比较结论：语义升级、同版本、降级、不可比
export type UpdateVersionOrder = 'upgrade' | 'same' | 'downgrade' | 'incomparable';

// 解析后的 semver 结构（构建元数据不参与排序，故不保留）
export interface SemverParts {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

// 解析版本字符串；非法或空输入返回 null
export function parseSemverParts(raw: string): SemverParts | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const match = SEMVER_RE.exec(raw.trim());
  if (!match) {
    return null;
  }
  const prerelease = match[4] ? match[4].split('.') : [];
  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
    patch: Number.parseInt(match[3], 10),
    prerelease,
  };
}

// 判断是否为纯数字标识符（用于预发布规则：数字标识符优先级低于字母标识符）
function isNumericIdentifier(value: string): boolean {
  return /^\d+$/.test(value);
}

// 比较预发布标识符数组：返回 -1/0/1
function comparePrerelease(a: string[], b: string[]): number {
  // 无预发布视为稳定版，优先级高于任何预发布
  if (a.length === 0 && b.length === 0) {
    return 0;
  }
  if (a.length === 0) {
    return 1;
  }
  if (b.length === 0) {
    return -1;
  }
  const max = Math.max(a.length, b.length);
  for (let index = 0; index < max; index += 1) {
    const left = a[index];
    const right = b[index];
    // 前缀相同但长度不同时，较长者优先级更高
    if (left === undefined) {
      return -1;
    }
    if (right === undefined) {
      return 1;
    }
    if (left === right) {
      continue;
    }
    const leftNumeric = isNumericIdentifier(left);
    const rightNumeric = isNumericIdentifier(right);
    // 数字标识符优先级低于字母标识符
    if (leftNumeric && !rightNumeric) {
      return -1;
    }
    if (!leftNumeric && rightNumeric) {
      return 1;
    }
    // 同为数字按数值比较，同为字母按 ASCII 比较
    if (leftNumeric && rightNumeric) {
      return Number.parseInt(left, 10) < Number.parseInt(right, 10) ? -1 : 1;
    }
    return left < right ? -1 : 1;
  }
  return 0;
}

// 按 semver 规则比较两个版本：current 小于 remote 返回 -1，相等 0，大于 1；非法返回 null
export function compareSemverVersions(current: string, remote: string): number | null {
  const a = parseSemverParts(current);
  const b = parseSemverParts(remote);
  if (!a || !b) {
    return null;
  }
  if (a.major !== b.major) {
    return a.major < b.major ? -1 : 1;
  }
  if (a.minor !== b.minor) {
    return a.minor < b.minor ? -1 : 1;
  }
  if (a.patch !== b.patch) {
    return a.patch < b.patch ? -1 : 1;
  }
  return comparePrerelease(a.prerelease, b.prerelease);
}

// 归类版本关系；任一版本不可比时返回 incomparable
export function classifyUpdateVersion(current: string, remote: string): UpdateVersionOrder {
  const order = compareSemverVersions(current, remote);
  if (order === null) {
    return 'incomparable';
  }
  // current 小于 remote 视为升级，大于视为降级
  if (order < 0) {
    return 'upgrade';
  }
  return order > 0 ? 'downgrade' : 'same';
}

// 是否应提示更新：仅当远端版本为合法且严格高于当前版本时返回 true
export function shouldPromptForUpdate(
  currentVersion: string,
  remoteVersion: string | null | undefined,
): boolean {
  if (typeof remoteVersion !== 'string' || !remoteVersion.trim()) {
    return false;
  }
  return classifyUpdateVersion(currentVersion, remoteVersion) === 'upgrade';
}
