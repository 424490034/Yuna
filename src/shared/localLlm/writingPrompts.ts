/**
 * Writing 模式的提示词构造：系统提示、场景写作请求与上下文裁剪。
 */
import type {
  WritingChapter,
  WritingJobKind,
  WritingProject,
  WritingProjectState,
  WritingScene,
} from './writing';
import { matchEntries } from './writingTriggers';
import { activeStateFacts, stateLinesForScene, UPDATE_STATE_TASK } from './writingState';
import { WRITING_CHECK_TASK } from './writingChecks';

// 设定集提示词字符预算
export const WRITING_BIBLE_BUDGET = 4000;

// 默认目标字数
export const WRITING_DEFAULT_WORDS = 600;

// 写作系统提示
export function writingSystemMessage(project: WritingProject): string {
  return [
    'You are a skilled novelist helping the author write their novel.',
    `The novel's working title is "${project.title || 'Untitled'}".`,
    'Write vivid, natural prose that fits the tone and point of view of the existing text.',
    'Continue seamlessly from the existing text without repeating it.',
    'Write only the story text: no title, no headings, no notes, no commentary.',
  ].join('\n');
}

// 查找场景及其章节
export function findWritingScene(
  state: WritingProjectState,
  sceneId: string,
): { chapter: WritingChapter; scene: WritingScene } | null {
  for (const chapter of state.outline.chapters) {
    const scene = chapter.scenes.find((item) => item.id === sceneId);
    if (scene) return { chapter, scene };
  }
  return null;
}

// 取场景之前的正文（最近若干字）
export function previousTextOf(state: WritingProjectState, sceneId: string, limit = 6000): string {
  const parts: string[] = [];
  let total = 0;
  for (const chapter of state.outline.chapters) {
    for (const scene of chapter.scenes) {
      const text = state.texts[scene.id] ?? '';
      if (scene.id === sceneId) {
        const tail = text.length > limit ? text.slice(-limit) : text;
        if (tail.trim()) parts.push(tail);
        return parts.join('\n\n');
      }
      if (text.trim()) {
        parts.push(text);
        total += text.length;
        while (total > limit * 2 && parts.length > 0) {
          const removed = parts.shift();
          total -= removed?.length ?? 0;
        }
      }
    }
  }
  return parts.join('\n\n');
}

// 取与当前场景相关的设定集文本
export function bibleTextForScene(
  state: WritingProjectState,
  sceneId: string,
  budget = WRITING_BIBLE_BUDGET,
): string {
  const found = findWritingScene(state, sceneId);
  if (!found) return '';
  const { scene } = found;
  const text = state.texts[sceneId] ?? '';
  const scan = `${scene.beats}\n${scene.summary}\n${text.slice(-3000)}`;
  const candidates = matchEntries(state.bible ?? [], scan, scene);
  const parts: string[] = [];
  let used = 0;
  for (const candidate of candidates) {
    const body = candidate.entry.body.trim();
    const block = `## ${candidate.entry.name} (${candidate.entry.kind})\n${body}`.trim();
    if (used + block.length > budget) continue;
    parts.push(block);
    used += block.length + 2;
  }
  return parts.join('\n\n');
}

// 场景写作的用户消息
export function writingUserMessage(
  state: WritingProjectState,
  sceneId: string,
  kind: WritingJobKind,
): string {
  const found = findWritingScene(state, sceneId);
  if (!found) return '';
  const { chapter, scene } = found;
  const lines: string[] = [];
  if (chapter.title.trim()) lines.push(`Chapter: ${chapter.title.trim()}`);
  if (chapter.summary.trim()) lines.push(`Chapter summary: ${chapter.summary.trim()}`);
  if (scene.title.trim()) lines.push(`Scene: ${scene.title.trim()}`);
  if (scene.beats.trim()) lines.push(`Scene plan:\n${scene.beats.trim()}`);
  if (scene.summary.trim()) lines.push(`What happens in this scene so far:\n${scene.summary.trim()}`);
  if (state.style && state.style.trim()) {
    lines.push(`Style notes (follow them):\n${state.style.trim()}`);
  }
  const bible = bibleTextForScene(state, sceneId);
  if (bible) {
    lines.push(
      `Story bible (use these characters and places; stay consistent with them):\n${bible}`,
    );
  }
  const stateLines = stateLinesForScene(
    state.state ?? [],
    state.outline,
    sceneId,
    state.bible ?? [],
  );
  if (stateLines.length > 0) {
    lines.push(
      `Tracked state (true before this scene; stay consistent with it):\n${stateLines.join('\n')}`,
    );
  }
  const text = state.texts[sceneId] ?? '';
  if (kind === 'continue' && text.trim()) {
    lines.push(`Current scene text (continue from the end):\n${text.slice(-6000)}`);
  }
  if (kind === 'rewrite' || kind === 'expand' || kind === 'condense' || kind === 'dialogue') {
    if (text.trim()) lines.push(`Current scene text:\n${text.slice(-8000)}`);
  }
  if (kind === 'summarizeChapter') {
    const parts: string[] = [];
    for (const item of chapter.scenes) {
      const sceneText = state.texts[item.id] ?? '';
      if (sceneText.trim()) parts.push(`Scene ${item.title || item.id}:\n${sceneText.slice(0, 4000)}`);
    }
    if (parts.length > 0) lines.push(`Chapter text:\n${parts.join('\n\n')}`);
  }
  const words = scene.targetWords ?? WRITING_DEFAULT_WORDS;
  switch (kind) {
    case 'continue':
      lines.push(
        `Continue this scene from where it stops, writing about ${words} characters of new prose. Output only the new text.`,
      );
      break;
    case 'scene':
      lines.push(
        'First give a short writing plan for this scene: at most 5 numbered points covering the entry, how the conflict develops, the turn, and the closing hook. Do not write the prose yet.',
      );
      break;
    case 'draft':
      lines.push(`Write this scene as prose, about ${words} characters. Output only the scene text.`);
      break;
    case 'rewrite':
      lines.push(
        'Rewrite the current scene text to be tighter and clearer: cut filler and repetition, keep the events, the voice and the point of view. Output only the rewritten scene text.',
      );
      break;
    case 'dialogue':
      lines.push(
        'Rewrite the current scene text as a dialogue-driven scene: let the characters speak, and keep only the action and description needed to follow it. Output only the rewritten scene text.',
      );
      break;
    case 'expand':
      lines.push(
        `Expand the current scene text with more detail (senses, gestures, inner reactions) to about ${words} characters. Keep the events and the voice. Output only the expanded scene text.`,
      );
      break;
    case 'condense':
      lines.push(
        'Condense the current scene text to about half its length, keeping the key events and the voice. Output only the condensed scene text.',
      );
      break;
    case 'summarizeScene':
      lines.push(
        'Summarize what happens in this scene in one to three sentences, for a story summary. Output only the summary.',
      );
      break;
    case 'summarizeChapter':
      lines.push(
        'Summarize this chapter in two to four sentences, for a story summary. Output only the summary.',
      );
      break;
  }
  return lines.join('\n\n');
}

// 检查场景的用户消息
export function writingCheckUserMessage(
  state: WritingProjectState,
  sceneId: string,
): string {
  const found = findWritingScene(state, sceneId);
  if (!found) return '';
  const { chapter, scene } = found;
  const lines: string[] = [];
  if (chapter.title.trim()) lines.push(`Chapter: ${chapter.title.trim()}`);
  if (chapter.summary.trim()) lines.push(`Chapter summary: ${chapter.summary.trim()}`);
  if (scene.title.trim()) lines.push(`Scene: ${scene.title.trim()}`);
  if (scene.beats.trim()) lines.push(`Scene plan:\n${scene.beats.trim()}`);
  if (scene.summary.trim()) lines.push(`What happens in this scene so far:\n${scene.summary.trim()}`);
  if (state.style && state.style.trim()) {
    lines.push(`Style notes (the scene must follow them):\n${state.style.trim()}`);
  }
  const bible = bibleTextForScene(state, sceneId);
  if (bible) lines.push(`Story bible:\n${bible}`);
  const stateLines = stateLinesForScene(
    state.state ?? [],
    state.outline,
    sceneId,
    state.bible ?? [],
  );
  if (stateLines.length > 0) lines.push(`Tracked state before this scene:\n${stateLines.join('\n')}`);
  const text = state.texts[sceneId] ?? '';
  lines.push(`The scene:\n${text}`);
  lines.push(WRITING_CHECK_TASK);
  return lines.join('\n\n');
}

// 更新状态建议的用户消息
export function writingUpdateStateUserMessage(
  state: WritingProjectState,
  sceneId: string,
): string {
  const found = findWritingScene(state, sceneId);
  if (!found) return '';
  const { chapter, scene } = found;
  const lines: string[] = [];
  if (chapter.title.trim()) lines.push(`Chapter: ${chapter.title.trim()}`);
  if (scene.title.trim()) lines.push(`Scene: ${scene.title.trim()}`);
  if (scene.summary.trim()) lines.push(`What happens in this scene so far:\n${scene.summary.trim()}`);
  const bible = bibleTextForScene(state, sceneId);
  if (bible) lines.push(`Story bible:\n${bible}`);
  const names = new Map((state.bible ?? []).map((entry) => [entry.id, entry.name]));
  const active = activeStateFacts(state.state ?? [], state.outline, sceneId);
  const stateLines = active.map((fact) => {
    const entity = names.get(fact.entity) ?? fact.entity;
    const about = fact.about ? ` about ${names.get(fact.about) ?? fact.about}` : '';
    return `[${fact.id}] ${entity} ${fact.kind}${about}: ${fact.value}`;
  });
  lines.push(
    `State before this scene (fact ids in brackets):\n${stateLines.length > 0 ? stateLines.join('\n') : '(none)'}`,
  );
  lines.push(`The scene:\n${state.texts[sceneId] ?? ''}`);
  lines.push(UPDATE_STATE_TASK);
  return lines.join('\n\n');
}

// 角色访谈的系统提示
export function writingInterviewSystem(state: WritingProjectState, entryId: string): string {
  const entry = (state.bible ?? []).find((item) => item.id === entryId);
  if (!entry) return '';
  const lines: string[] = [
    `You are ${entry.name}, a character from the novel "${state.project.title}". Answer the author's questions in character, in your own voice; stay consistent with the story notes and the facts below. Do not write story prose for the author: just talk as ${entry.name}.`,
  ];
  if (entry.body.trim()) lines.push(`Character notes:\n${entry.body.trim()}`);
  if (state.style && state.style.trim()) {
    lines.push(`Style notes (keep this voice):\n${state.style.trim()}`);
  }
  const names = new Map((state.bible ?? []).map((item) => [item.id, item.name]));
  const facts = (state.state ?? []).filter((fact) => fact.until === null);
  if (facts.length > 0) {
    const factLines = facts.map((fact) => {
      const entity = names.get(fact.entity) ?? fact.entity;
      return `- ${entity} ${fact.kind}: ${fact.value}`;
    });
    lines.push(`Current facts (stay consistent with them):\n${factLines.join('\n')}`);
  }
  return lines.join('\n\n');
}
