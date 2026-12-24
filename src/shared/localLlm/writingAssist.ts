/**
 * 设定条目辅助：为条目生成三种描述备选（options），或按故事背景建议新条目（suggest）。纯逻辑。
 */
import { findJson } from './writingGuided';

// 辅助种类
export type WritingAssistKind = 'options' | 'suggest';

// 条目模板的显示名
export const BIBLE_KIND_LABELS: Record<string, string> = {
  character: 'character',
  place: 'place',
  lore: 'lore / world rule',
  other: 'item or note',
};

// 系统提示
export const ASSIST_SYSTEM =
  'You help an author keep a story bible. Stay consistent with the story notes you are given and do not invent ' +
  'contradictions. Answer only with JSON that matches the requested shape, with no commentary.';

// 故事背景段
function storyLines(story: { title: string; genre: string; premise: string }): string[] {
  const lines: string[] = [];
  if (story.title.trim()) lines.push(`Story: ${story.title.trim()}`);
  if (story.genre.trim()) lines.push(`Genre: ${story.genre.trim()}`);
  if (story.premise.trim()) lines.push(`Premise: ${story.premise.trim()}`);
  return lines;
}

// 三种描述备选的提示词
export function assistOptionsPrompt(input: {
  kind: string;
  name: string;
  aliases: string[];
  body: string;
  story: { title: string; genre: string; premise: string };
}): string {
  const label = BIBLE_KIND_LABELS[input.kind] ?? 'entry';
  return [
    ...storyLines(input.story),
    `Write three alternative bible descriptions of this ${label}: ${input.name}${
      input.aliases.length ? ` (also known as: ${input.aliases.join(', ')})` : ''
    }.`,
    input.body.trim() ? `Current description (keep the facts, vary the telling):\n${input.body.trim()}` : '',
    'Each description: two to four sentences, concrete, no title, no lists.',
    'Reply as JSON: {"options": ["...", "...", "..."]}.',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

// 建议新条目的提示词
export function assistSuggestPrompt(input: {
  kind: string;
  existingNames: string[];
  story: { title: string; genre: string; premise: string };
}): string {
  const label = BIBLE_KIND_LABELS[input.kind] ?? 'entry';
  return [
    ...storyLines(input.story),
    `Suggest 3 to 6 ${label} entries this story still needs`,
    input.existingNames.length ? ` (do not repeat: ${input.existingNames.slice(0, 60).join(', ')})` : '',
    ', each with a one-line summary of who or what it is and why the story needs it.',
    'Reply as JSON: {"cards": [{"name": "...", "line": "..."}]}.',
  ].join('');
}

// 解析三种备选
export function parseAssistOptions(raw: string): string[] {
  const found = findJson(raw) as { options?: unknown } | undefined;
  const list = Array.isArray(found?.options) ? found.options : [];
  return list
    .filter((option): option is string => typeof option === 'string' && option.trim() !== '')
    .map((option) => option.trim())
    .slice(0, 3);
}

// 解析建议卡片
export function parseAssistSuggest(raw: string): { name: string; line: string }[] {
  const found = findJson(raw) as { cards?: unknown } | undefined;
  const list = Array.isArray(found?.cards) ? found.cards : [];
  const out: { name: string; line: string }[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const card = item as Record<string, unknown>;
    const name = typeof card.name === 'string' ? card.name.trim() : '';
    const line = typeof card.line === 'string' ? card.line.trim() : '';
    if (!name) continue;
    out.push({ name, line });
    if (out.length >= 6) break;
  }
  return out;
}
