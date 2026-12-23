// info Design Brief 8 节 Markdown 解析（渲染层 BriefCard 与主进程 brief.ts 共用，零依赖主进程模块）
// info 标题契约与主进程 prompts.ts BRIEF_SECTIONS 对应；标点变体容错，缺节不补由调用方决定展示

/** Brief 分节（渲染层 BriefCard 与主进程解析共用） */
export interface BriefSection {
  /** 节序号 1-8 */
  index: number;
  /** 节标题（不含序号） */
  title: string;
  /** 节正文 */
  body: string;
  /** 正文条目数（按行拆 `- ` 或 `1. ` 前缀计；无条目按段落计 1） */
  itemCount: number;
}

/** 8 节标题关键词（匹配 `### <n> <关键词...>` 形式） */
const SECTION_KEYWORDS: readonly string[] = [
  '目标与边界',
  '根问题',
  '已明确',
  '当前理解',
  '候选方案',
  '风险与否定项',
  '建议与下一步',
  '待澄清',
  '元数据',
];

/** 节标题行匹配（### 或 ## 前缀 + 序号 1-8 + 任意标点分隔 + 关键词） */
const HEADING_RE = /^#{2,4}\s*(\d)\s*[.、：:．]?\s*(.+)$/;

/** 判断标题是否命中 8 节关键词之一 */
function matchSectionKeyword(title: string): boolean {
  return SECTION_KEYWORDS.some((kw) => title.includes(kw));
}

/** 判断单行是否为条目行（`- ` 无序或 `1. ` 有序前缀） */
function isItemLine(line: string): boolean {
  return /^[-*]\s+/.test(line) || /^\d+[.、]\s*/.test(line);
}

/**
 * 解析 8 节 Brief Markdown（缺节 index 缺失即视为缺失节——不补'未提取'，由调用方决定展示）
 */
export function parseBriefSections(markdown: string): BriefSection[] {
  const sections: BriefSection[] = [];
  /** 当前正在收集的节（无活动节时标题外内容丢弃） */
  let current: { index: number; title: string; bodyLines: string[] } | null = null;
  const lines = markdown.split('\n');
  for (const line of lines) {
    const m = HEADING_RE.exec(line.trim());
    if (m && m[1] !== undefined && m[2] !== undefined && matchSectionKeyword(m[2])) {
      // info 新节开始：收拢上一节
      if (current) {
        sections.push(finishSection(current));
      }
      current = { index: Number(m[1]), title: m[2].trim(), bodyLines: [] };
      continue;
    }
    if (current) {
      current.bodyLines.push(line);
    }
  }
  if (current) {
    sections.push(finishSection(current));
  }
  return sections;
}

/** 收拢一节：剥离正文首尾空行并计数条目 */
function finishSection(section: { index: number; title: string; bodyLines: string[] }): BriefSection {
  const bodyLines = [...section.bodyLines];
  while (bodyLines.length > 0 && bodyLines[0]!.trim() === '') {
    bodyLines.shift();
  }
  while (bodyLines.length > 0 && bodyLines[bodyLines.length - 1]!.trim() === '') {
    bodyLines.pop();
  }
  const itemLines = bodyLines.filter((line) => isItemLine(line.trim()));
  const body = bodyLines.join('\n');
  // info 有条目行按条目计；无条目但有正文按段落计 1；纯空正文计 0
  const itemCount = itemLines.length > 0 ? itemLines.length : body.length > 0 ? 1 : 0;
  return { index: section.index, title: section.title, body, itemCount };
}
