/**
 * 写作状态追踪的纯逻辑：场景位置、某场景生效的状态事实与提示词文本。
 */
import type {
  WritingBibleEntry,
  WritingOutline,
  WritingStateFact,
} from './writing';

// 状态事实类型中文标签
export const WRITING_STATE_KIND_LABELS: Record<WritingStateFact['kind'], string> = {
  location: '位置',
  knows: '知道',
  carries: '携带',
  condition: '状态',
  relationship: '关系',
  other: '其他',
};

// 场景 ID → 在全书中的位置（从 0 开始）
export function scenePositions(outline: WritingOutline): Map<string, number> {
  const out = new Map<string, number>();
  let index = 0;
  for (const chapter of outline.chapters) {
    for (const scene of chapter.scenes) {
      out.set(scene.id, index);
      index += 1;
    }
  }
  return out;
}

// 在某个场景生效的状态事实
export function activeStateFacts(
  facts: WritingStateFact[],
  outline: WritingOutline,
  sceneId: string,
): WritingStateFact[] {
  const positions = scenePositions(outline);
  const current = positions.get(sceneId);
  if (current === undefined) return [];
  return facts.filter((fact) => {
    const from = positions.get(fact.from);
    if (from === undefined || from > current) return false;
    if (fact.until !== null) {
      const until = positions.get(fact.until);
      if (until !== undefined && until <= current) return false;
    }
    return true;
  });
}

// 把生效的状态事实格式化为提示词行
export function stateLinesForScene(
  facts: WritingStateFact[],
  outline: WritingOutline,
  sceneId: string,
  bible: WritingBibleEntry[],
): string[] {
  const names = new Map(bible.map((entry) => [entry.id, entry.name]));
  return activeStateFacts(facts, outline, sceneId).map((fact) => {
    const entity = names.get(fact.entity) ?? fact.entity;
    const label = WRITING_STATE_KIND_LABELS[fact.kind];
    if (fact.kind === 'relationship' && fact.about) {
      const about = names.get(fact.about) ?? fact.about;
      return `- ${entity} ${label} ${about}: ${fact.value}`;
    }
    return `- ${entity} ${label}: ${fact.value}`;
  });
}
