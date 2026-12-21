/**
 * 写作状态追踪的纯逻辑：场景位置、某场景生效的状态事实与提示词文本。
 */
import type {
  WritingBibleEntry,
  WritingOutline,
  WritingStateFact,
  WritingStateKind,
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

// 模型建议的状态变化
export type WritingStateChange =
  | { op: 'add'; entity: string; kind: WritingStateKind; value: string; about: string | null }
  | { op: 'end'; factId: string; reason: string };

// 状态变化回复的 JSON Schema
export const UPDATE_STATE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['changes'],
  properties: {
    changes: {
      type: 'array',
      items: {
        anyOf: [
          {
            type: 'object',
            additionalProperties: false,
            required: ['op', 'entity', 'kind', 'value', 'about'],
            properties: {
              op: { type: 'string', enum: ['add'] },
              entity: { type: 'string' },
              kind: { type: 'string', enum: Object.keys(WRITING_STATE_KIND_LABELS) },
              value: { type: 'string' },
              about: { type: ['string', 'null'] },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['op', 'factId', 'reason'],
            properties: {
              op: { type: 'string', enum: ['end'] },
              factId: { type: 'string' },
              reason: { type: 'string' },
            },
          },
        ],
      },
    },
  },
};

// 更新状态的任务说明
export const UPDATE_STATE_TASK =
  "Update the tracked state from the scene. Report what became true in this scene and what stopped being " +
  "true in it, as the characters' situation changes (where they are, what they know or carry, their " +
  'condition, how they stand with each other). Only report changes the scene itself shows; do not repeat ' +
  'anything in the state before the scene or already recorded for this scene. ' +
  '"add" gives entity (the name of a bible entry), kind (location, knows, carries, condition, relationship ' +
  'or other), value (one short line) and about (the other entry\'s name for a relationship, otherwise null). ' +
  '"end" gives the factId from the state before the scene, in brackets, and a short reason. ' +
  'If nothing changed, reply with an empty list. ' +
  'Reply as JSON: {"changes": [{"op": "add", "entity": "...", "kind": "location", "value": "...", ' +
  '"about": null}, {"op": "end", "factId": "...", "reason": "..."}]}.';

// 从回复中找出 JSON 对象
function findJsonObject(raw: string): unknown {
  const text = raw.trim();
  const tryParse = (value: string): unknown => {
    try {
      return JSON.parse(value);
    } catch {
      return undefined;
    }
  };
  const whole = tryParse(text);
  if (whole && typeof whole === 'object') return whole;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fenced) {
    const value = tryParse(fenced[1].trim());
    if (value && typeof value === 'object') return value;
  }
  const start = text.indexOf('{');
  if (start !== -1) {
    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (ch === '\\') i += 1;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}' && --depth === 0) {
        const value = tryParse(text.slice(start, i + 1));
        if (value && typeof value === 'object') return value;
      }
    }
  }
  return undefined;
}

// 解析状态变化回复
export function parseUpdateStateReply(raw: string): WritingStateChange[] {
  const found = findJsonObject(raw) as { changes?: unknown } | undefined;
  const list = Array.isArray(found?.changes) ? found.changes : [];
  const kinds = Object.keys(WRITING_STATE_KIND_LABELS) as WritingStateKind[];
  const out: WritingStateChange[] = [];
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue;
    const change = item as Record<string, unknown>;
    if (change.op === 'add') {
      const entity = typeof change.entity === 'string' ? change.entity.trim() : '';
      const value = typeof change.value === 'string' ? change.value.trim() : '';
      if (!entity || !value) continue;
      const kind = kinds.includes(change.kind as WritingStateKind)
        ? (change.kind as WritingStateKind)
        : 'other';
      out.push({
        op: 'add',
        entity,
        kind,
        value,
        about: typeof change.about === 'string' && change.about.trim() ? change.about.trim() : null,
      });
    } else if (change.op === 'end') {
      const factId = typeof change.factId === 'string' ? change.factId.trim() : '';
      if (!factId) continue;
      out.push({
        op: 'end',
        factId,
        reason: typeof change.reason === 'string' ? change.reason.trim() : '',
      });
    }
  }
  return out;
}
