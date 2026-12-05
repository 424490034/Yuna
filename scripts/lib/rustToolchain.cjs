'use strict';

// info 上游固定 Rust 通道
const PINNED_RUST_CHANNEL = 'nightly-2026-11-08';

// info 上游最低 Rust 版本
const MIN_RUST_VERSION = '1.101';

/**
 * 解析 rustc 版本号
 * @param {string} output rustc --version 输出
 * @returns {string} 语义版本，解析失败返回空字符串
 */
function parseRustcVersion(output) {
  if (typeof output !== 'string') return '';
  const match = output.match(/rustc\s+(\d+)\.(\d+)\.(\d+)/);
  return match ? `${match[1]}.${match[2]}.${match[3]}` : '';
}

/**
 * 比较版本是否达到最低要求
 * @param {string} version 当前版本
 * @param {string} minimum 最低版本
 * @returns {boolean} 是否满足
 */
function isRustVersionAtLeast(version, minimum) {
  const current = String(version)
    .split('.')
    .map((part) => Number.parseInt(part, 10));
  const required = String(minimum)
    .split('.')
    .map((part) => Number.parseInt(part, 10));
  for (let index = 0; index < Math.max(current.length, required.length); index += 1) {
    const left = Number.isFinite(current[index]) ? current[index] : 0;
    const right = Number.isFinite(required[index]) ? required[index] : 0;
    if (left > right) return true;
    if (left < right) return false;
  }
  return true;
}

/**
 * 合并 PATH 条目并去重
 * @param {string[]} entries 待加入条目
 * @param {string} existing 现有 PATH
 * @param {string} delimiter 路径分隔符
 * @returns {string[]} 去重后的条目
 */
function mergePathEntries(entries, existing, delimiter) {
  const result = [];
  const seen = new Set();
  for (const entry of [...entries, ...String(existing ?? '').split(delimiter)]) {
    const value = typeof entry === 'string' ? entry.trim() : '';
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

module.exports = {
  PINNED_RUST_CHANNEL,
  MIN_RUST_VERSION,
  parseRustcVersion,
  isRustVersionAtLeast,
  mergePathEntries,
};
