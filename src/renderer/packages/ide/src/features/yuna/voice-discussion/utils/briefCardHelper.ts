/**
 * Brief 卡辅助：8+1 节解析消费 + 元数据键值提取（时长胶囊用）。
 * 复用 shared 解析器 parseBriefSections，渲染层不做第二套标题契约。
 */

import { parseBriefSections } from '../../../../../../../../shared/ide/discussionBriefSections';
import type { BriefSection } from '../../../../../../../../shared/ide/discussionBriefSections';

/** 「下一步行动」节序号（建议与下一步，默认展开） */
export const NEXT_STEP_SECTION_INDEX = 7;

/** 元数据节序号 */
export const META_SECTION_INDEX = 9;

/** 元数据键值行 */
export interface BriefMetaEntry {
  /** 键（如「讨论时长」） */
  key: string;
  /** 值（如 05:30） */
  value: string;
}

/**
 * 解析 Brief Markdown 为展示分节（元数据节拆出单独返回，分节列表只含 1-8 节）
 */
export function splitBriefSections(markdown: string): {
  /** 1-8 节（缺节不含） */
  sections: BriefSection[];
  /** 元数据键值行（序号 9 节的 `- 键：值` 列表） */
  metaEntries: BriefMetaEntry[];
} {
  const all = parseBriefSections(markdown);
  const sections: BriefSection[] = [];
  let metaEntries: BriefMetaEntry[] = [];
  for (const section of all) {
    if (section.index === META_SECTION_INDEX) {
      metaEntries = parseMetaEntries(section.body);
      continue;
    }
    sections.push(section);
  }
  return { sections, metaEntries };
}

/** 解析元数据节正文为键值行（`- 讨论时长：05:30` → { key, value }） */
function parseMetaEntries(body: string): BriefMetaEntry[] {
  const entries: BriefMetaEntry[] = [];
  for (const line of body.split('\n')) {
    const m = /^[-*]\s*([^：:]+)[：:]\s*(.+)$/.exec(line.trim());
    if (m?.[1] && m[2]) {
      entries.push({ key: m[1].trim(), value: m[2].trim() });
    }
  }
  return entries;
}

/** 元数据时长键（讨论时长：05:30） */
const META_DURATION_KEY = '讨论时长';

/**
 * 从元数据键值提取讨论时长（mm:ss；缺失返回 null）
 */
export function extractDurationFromMeta(entries: BriefMetaEntry[]): string | null {
  const hit = entries.find((entry) => entry.key === META_DURATION_KEY);
  return hit ? hit.value : null;
}

/** 判断单行是否 checkbox 条目（`- [ ]` / `- [x]`） */
export function isCheckboxLine(line: string): boolean {
  return /^[-*]\s*\[( |x|X)\]\s*/.test(line.trim());
}

/** checkbox 行解析（文案 + 初始勾选态） */
export interface CheckboxItem {
  /** 展示文案 */
  label: string;
  /** 初始是否勾选 */
  checked: boolean;
}

/** 解析 checkbox 行为条目（`- [x] 确认注入` → { label, checked }） */
export function parseCheckboxLine(line: string): CheckboxItem | null {
  const m = /^[-*]\s*\[( |x|X)\]\s*(.+)$/.exec(line.trim());
  if (!m?.[2]) {
    return null;
  }
  return { label: m[2].trim(), checked: m[1]?.toLowerCase() === 'x' };
}
