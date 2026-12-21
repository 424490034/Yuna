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
  const text = state.texts[sceneId] ?? '';
  if (kind === 'continue' && text.trim()) {
    lines.push(`Current scene text (continue from the end):\n${text.slice(-6000)}`);
  }
  const words = scene.targetWords ?? WRITING_DEFAULT_WORDS;
  lines.push(
    kind === 'continue'
      ? `Continue this scene from where it stops, writing about ${words} characters of new prose. Output only the new text.`
      : `Write this scene as prose, about ${words} characters. Output only the scene text.`,
  );
  return lines.join('\n\n');
}
