// src/main/utils/binary/binarySemver.ts
// info 编码 CLI 版本 semver 工具（纯函数，供应用事实计算与安装验证使用）

// info semver 严格正则（含可选 v 前缀、预发布、构建元数据）
const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

// info 归一化版本：去 v 前缀 + 去首尾空格；空输入返回空串
export function normalizeVersion(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed.replace(/^v/, '').trim();
}

// info 判断是否为合法 semver（含可选 v 前缀）
export function isValidSemver(raw: string): boolean {
  const normalized = raw.trim().replace(/^v/, '');
  return SEMVER_RE.test(normalized);
}

// info 归一化后精确比对（版本感知核心）
export function isSameVersion(a: string, b: string): boolean {
  const na = normalizeVersion(a);
  const nb = normalizeVersion(b);
  if (!na || !nb) return false;
  return na === nb;
}
