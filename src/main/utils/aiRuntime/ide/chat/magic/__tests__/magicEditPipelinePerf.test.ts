// info magic 编辑管线：1k/10k 行逐行操作编译、区间 diff 与语法守卫串通回归
import { applyUnifiedDiff, buildRangeUnifiedDiff } from '../../agentSnapshotCore';
import { applyDescribedChange } from '../magicApplyCore';
import { compileLineEdits } from '../magicLinesCore';
import type { MagicApplyOutcome, MagicReplaceEdit } from '../magicTypes';

/** 生成指定行数文本（每行独立 token，便于精确 sub 定位） */
function buildContent(lines: number): string {
  return Array.from({ length: lines }, (_, index) => `line-${index}`).join('\n');
}

/** 在 LF 文本上按唯一 old_string 应用替换 */
function splice(content: string, edit: MagicReplaceEdit): string {
  const at = content.indexOf(edit.old_string);
  return content.slice(0, at) + edit.new_string + content.slice(at + edit.old_string.length);
}

/** 替换文本按行切分（末尾换行是分隔符，不额外产生空行） */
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

/** 由精确替换生成区间 diff（与运行期同口径的展示差异） */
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

describe('magic 逐行操作在大文件上的定位与 diff', () => {
  it('1k/10k 行 sub 操作只产生局部精确替换与邻域 diff', () => {
    for (const lines of [1_000, 10_000]) {
      const content = buildContent(lines);
      const target = lines - 100;
      const targetText = `line-${target - 1}`;
      const compiled = compileLineEdits(
        `["sub",${target},"${targetText}","${targetText}-updated"]`,
        content,
        { text: content, partial: false },
      );
      expect('edit' in compiled).toBe(true);
      if (!('edit' in compiled)) return;
      const next = splice(content, compiled.edit);
      expect(next).toContain(`${targetText}-updated`);
      const diff = editDiff(content, compiled.edit);
      expect(diff).toContain(`-${targetText}`);
      expect(diff).toContain(`+${targetText}-updated`);
      expect(diff).not.toContain('line-0');
      const applied = applyUnifiedDiff(content, diff);
      expect(applied.ok).toBe(true);
      expect(applied.content).toBe(next);
    }
  });

  it('10k 行文件删除区间只生成局部纯删除 hunk', () => {
    const content = buildContent(10_000);
    const compiled = compileLineEdits(
      '["delete",5000,5001]',
      content,
      { text: content, partial: false },
    );
    expect('edit' in compiled).toBe(true);
    if (!('edit' in compiled)) return;
    const next = splice(content, compiled.edit);
    const diff = editDiff(content, compiled.edit);
    expect(diff).toContain('-line-4999');
    expect(diff).toContain('-line-5000');
    expect(diff.length).toBeLessThan(2_000);
    const applied = applyUnifiedDiff(content, diff);
    expect(applied.ok).toBe(true);
    expect(applied.content).toBe(next);
  });
});

describe('applyDescribedChange 守卫与落盘串通', () => {
  it('1k 行文件精确改动经区间语法守卫后应用成功', async () => {
    const content = buildContent(1_000);
    let appliedEdit: MagicReplaceEdit | undefined;
    const outcome: MagicApplyOutcome = await applyDescribedChange({
      path: 'src/magic.ts',
      change: 'Update line-999',
      content,
      views: [{ text: content, partial: false }],
      deps: {
        complete: async () => ({ text: '["sub",1000,"line-999","line-999-updated"]', truncated: false }),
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
