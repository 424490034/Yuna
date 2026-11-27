/**
 * magic 草稿循环在 1k/10k 行文件上的定位与 diff 展示回归。
 */
import { applyUnifiedDiff, buildRangeUnifiedDiff } from '../../agentSnapshotCore';
import { applyDescribedChange } from '../magicApplyCore';
import { applyMagicReplace } from '../magicDraftCore';
import type { MagicApplyOutcome, MagicReplaceEdit } from '../magicTypes';

/** 生成指定行数的编号文本 */
function buildContent(lines: number): string {
  return Array.from({ length: lines }, (_, index) => `line-${index}`).join('\n');
}

/** 按 LF 文本上的唯一 old_string 应用替换 */
function splice(content: string, edit: MagicReplaceEdit): string {
  const at = content.indexOf(edit.old_string);
  return content.slice(0, at) + edit.new_string + content.slice(at + edit.old_string.length);
}

/** 替换文本按行拆分 */
function splitEditLines(text: string): string[] {
  if (text === '') {
    return [];
  }
  const lines = text.split('\n');
  if (text.endsWith('\n')) {
    lines.pop();
  }
  return lines;
}

/** 由精确替换生成局部 diff */
function editDiff(content: string, edit: MagicReplaceEdit): string {
  const at = content.indexOf(edit.old_string);
  const startLine = content.slice(0, at).split('\n').length;
  return buildRangeUnifiedDiff('src/magic.ts', content, [
    {
      startLine,
      oldLineCount: splitEditLines(edit.old_string).length,
      newLines: splitEditLines(edit.new_string),
    },
  ]);
}

describe('magic 草稿替换在大文件上的定位与 diff', () => {
  it('1k/10k 行只产生局部 diff', () => {
    for (const lines of [1_000, 10_000]) {
      const content = buildContent(lines);
      const target = lines - 100;
      const targetText = `line-${target - 1}`;
      const result = applyMagicReplace(content, {
        old_string: targetText,
        new_string: `${targetText}-updated`,
      });
      expect('content' in result).toBe(true);
      if (!('content' in result)) return;
      const edit = { old_string: targetText, new_string: `${targetText}-updated` };
      const diff = editDiff(content, edit);
      expect(diff).toContain(`-${targetText}`);
      expect(diff).toContain(`+${targetText}-updated`);
      expect(diff).not.toContain('line-0');
      const applied = applyUnifiedDiff(content, diff);
      expect(applied.ok).toBe(true);
      expect(applied.content).toBe(result.content);
    }
  });
});

describe('applyDescribedChange 补全链路', () => {
  it('1k 文件精确改动经语法校验后应用成功', async () => {
    const content = buildContent(1_000);
    let appliedEdit: MagicReplaceEdit | undefined;
    const outcome: MagicApplyOutcome = await applyDescribedChange({
      path: 'src/magic.ts',
      change: 'Update line-999',
      content,
      views: [{ text: content, partial: false }],
      deps: {
        complete: async (request) =>
          request.includes('<tool_results>')
            ? { text: 'DONE', truncated: false }
            : { text: JSON.stringify({ name: 'replace', arguments: { old_string: 'line-999', new_string: 'line-999-updated' } }), truncated: false },
        parses: async () => true,
        apply: async (edit) => {
          appliedEdit = edit;
          splice(content, edit);
          return { diff: editDiff(content, edit) };
        },
      },
    });
    expect(appliedEdit?.new_string).toContain('line-999-updated');
    expect(outcome.diff).toContain('+line-999-updated');
  });
});
