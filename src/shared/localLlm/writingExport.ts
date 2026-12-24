/**
 * Writing 全书导出：把大纲与场景正文拼成 Markdown 或纯文本。
 */
import type { WritingProjectState } from './writing';

// 导出格式
export type WritingExportFormat = 'markdown' | 'text';

// 导出全书文本
export function exportWritingBook(
  state: WritingProjectState,
  format: WritingExportFormat,
): string {
  const lines: string[] = [];
  const title = state.project.title.trim() || '未命名作品';
  lines.push(format === 'markdown' ? `# ${title}` : title, '');
  for (const chapter of state.outline.chapters) {
    const chapterTitle = chapter.title.trim() || '未命名章节';
    lines.push(format === 'markdown' ? `## ${chapterTitle}` : chapterTitle, '');
    for (const scene of chapter.scenes) {
      const text = (state.texts[scene.id] ?? '').trim();
      if (!text) continue;
      if (format === 'markdown' && scene.title.trim()) {
        lines.push(`### ${scene.title.trim()}`, '');
      }
      lines.push(text, '');
    }
  }
  return `${lines.join('\n').trimEnd()}\n`;
}
