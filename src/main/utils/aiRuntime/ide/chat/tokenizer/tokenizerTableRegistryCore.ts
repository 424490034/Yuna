/**
 * 词表登记核心
 *
 * 构建脚本与单测共用的纯函数层：
 * - 从词表资源核心源码解析表清单（单一事实来源，脚本不再维护副本）；
 * - 摘要登记回写：把实际 SHA-256 写回源码对应条目，diff 人工可审。
 */
import type { TokenizerTableEntry } from './tokenizerTableCore';
import type { TokenizerFamily } from './tokenizerTypes';

/** 表清单条目解析规则（字段顺序与词表资源核心声明一致） */
const TABLE_ENTRY_PATTERN =
  /family:\s*'([^']+)'\s*,\s*fileName:\s*'([^']+)'\s*,\s*url:\s*'([^']+)'\s*,\s*sha256:\s*'([^']*)'/g;

/** 合法 SHA-256 摘要格式（64 位十六进制小写） */
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

/**
 * 从词表资源核心源码解析表清单
 *
 * @param source 源码文本
 * @returns 表清单（按声明顺序；解析不到返回空数组）
 */
export function parseTokenizerTableEntriesFromSource(source: string): TokenizerTableEntry[] {
  const entries: TokenizerTableEntry[] = [];
  for (const match of source.matchAll(TABLE_ENTRY_PATTERN)) {
    entries.push({
      family: match[1] as TokenizerFamily,
      fileName: match[2],
      url: match[3],
      sha256: match[4],
    });
  }
  return entries;
}

/**
 * 把指定族的登记摘要回写为实际值（纯函数，返回替换后的源码文本）
 *
 * @param source 词表资源核心源码文本
 * @param family 编码族
 * @param sha256 实际摘要（64 位十六进制小写）
 * @returns 回写后的源码文本
 * @throws 未登记该族、摘要字段缺失或摘要格式非法时抛错
 */
export function applyTokenizerTableSha256(
  source: string,
  family: TokenizerFamily,
  sha256: string,
): string {
  if (!SHA256_PATTERN.test(sha256)) {
    throw new Error(`SHA-256 格式非法：${sha256}`);
  }
  const familyAnchor = `family: '${family}'`;
  const familyIndex = source.indexOf(familyAnchor);
  if (familyIndex < 0) {
    throw new Error(`词表清单未登记该族：${family}`);
  }
  // info 以下一个条目的 family 锚为界，确保只改当前条目的摘要字段
  const boundary = source.indexOf("family: '", familyIndex + familyAnchor.length);
  const scopeEnd = boundary < 0 ? source.length : boundary;
  const shaAnchor = "sha256: '";
  const shaStart = source.indexOf(shaAnchor, familyIndex);
  if (shaStart < 0 || shaStart >= scopeEnd) {
    throw new Error(`词表条目缺少摘要字段：${family}`);
  }
  const valueStart = shaStart + shaAnchor.length;
  const valueEnd = source.indexOf("'", valueStart);
  if (valueEnd < 0) {
    throw new Error(`词表条目摘要字段未闭合：${family}`);
  }
  return `${source.slice(0, valueStart)}${sha256}${source.slice(valueEnd)}`;
}
