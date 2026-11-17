/**
 * 生态条目 frontmatter 读取：仅解析面板展示需要的字符串字段。
 */
import fs from 'node:fs';

/** frontmatter 字段（仅取展示需要的字符串字段） */
export interface EcosystemFrontmatterMeta {
  /** 名称 */
  name?: string;
  /** 描述 */
  description?: string;
  /** 版本 */
  version?: string;
  /** 隐藏标记（hide / disable-model-invocation） */
  hide?: boolean;
}

/**
 * 读取 markdown frontmatter 的展示字段
 *
 * @param filePath 文件路径
 * @returns 展示字段（缺失/无 frontmatter 返回空对象）
 */
export function readEcosystemFrontmatter(filePath: string): EcosystemFrontmatterMeta {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return {};
  }
  if (!raw.startsWith('---')) {
    return {};
  }
  const endIndex = raw.indexOf('\n---', 3);
  if (endIndex === -1) {
    return {};
  }
  const block = raw.slice(3, endIndex);
  const meta: EcosystemFrontmatterMeta = {};
  for (const line of block.split('\n')) {
    const match = /^(name|description|version|hide|disable-model-invocation)\s*:\s*(.*)$/.exec(
      line.trim(),
    );
    if (!match) {
      continue;
    }
    const value = match[2].trim().replace(/^["']|["']$/g, '');
    if (match[1] === 'hide' || match[1] === 'disable-model-invocation') {
      meta.hide = value === 'true';
      continue;
    }
    if (!value) {
      continue;
    }
    if (match[1] === 'name') {
      meta.name = value;
    } else if (match[1] === 'description') {
      meta.description = value;
    } else {
      meta.version = value;
    }
  }
  return meta;
}
