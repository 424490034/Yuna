/**
 * teamNarrativeCore — 团队叙述文本清洗纯核心（洋葱圈 Core 层）
 * lead 直答/专家产出/汇总陈述的展示清洗：剥离 markdown 围栏、<details> 折叠块
 * 与尾部裸 JSON，避免结构化残余原样透给用户。纯函数无 IO。
 */

/** 剥离成对 ``` 围栏块与未闭合的流式围栏残余 */
export function stripFencedBlocks(text: string): string {
  const closed = text.replace(/```[\s\S]*?```/g, '');
  // info 流式中断遗留的未闭合围栏一并剥离
  const unclosed = closed.replace(/```[\s\S]*$/m, '');
  return unclosed.trim();
}

/** 剥离 <details> 折叠块（模型输出的常见结构化残余） */
export function stripDetailsBlocks(text: string): string {
  return text.replace(/<details\b[^>]*>[\s\S]*?<\/details>/gi, '').trim();
}

/** 剥离首行之后的裸 JSON 段（叙述后粘贴的计划/数据残余） */
export function stripTrailingRawJson(text: string): string {
  const normalized = text.trim();
  if (!normalized) {
    return '';
  }
  const lines = normalized.split('\n');
  const rawJsonStart = lines.findIndex(
    (line, index) => index > 0 && /^\s*[{[]/.test(line),
  );
  if (rawJsonStart <= 0) {
    return normalized;
  }
  return lines.slice(0, rawJsonStart).join('\n').trim();
}

/**
 * 提取可交付用户的叙述文本：围栏 → details → 尾部 JSON 三级剥离，
 * 全部剥离失败时回退原文；多余空行收敛为单空行
 */
export function extractNarrative(text: string): string {
  const normalized = String(text ?? '').trim();
  if (!normalized) {
    return '';
  }
  const withoutFence = stripFencedBlocks(normalized);
  const withoutDetails = stripDetailsBlocks(withoutFence || normalized);
  const withoutJson = stripTrailingRawJson(
    withoutDetails || withoutFence || normalized,
  );
  return (withoutJson || withoutDetails || withoutFence || normalized)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** agent 产出的展示归一：叙述提取为空时回退累积原文 */
export function normalizeAgentSummary(raw: string, fallback: string): string {
  return extractNarrative(raw) || fallback;
}
