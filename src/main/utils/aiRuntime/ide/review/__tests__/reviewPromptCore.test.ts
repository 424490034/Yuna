/**
 * reviewPromptCore 单测 — 提示词契约与 diff 渲染
 */

import { buildReviewerUserPrompt, renderReviewDiff, REVIEWER_SYSTEM_PROMPT } from '../reviewPromptCore';

/** 构造单文件 */
function file(path: string, rawDiff: string) {
  return { path, linesAdded: 1, linesRemoved: 0, rawDiff };
}

describe('REVIEWER_SYSTEM_PROMPT', () => {
  it('包含结论行与问题行契约', () => {
    expect(REVIEWER_SYSTEM_PROMPT).toContain('### Verdict: APPROVED');
    expect(REVIEWER_SYSTEM_PROMPT).toContain('### Verdict: NEEDS_REVISION');
    expect(REVIEWER_SYSTEM_PROMPT).toContain('P<0-3>');
  });
});

describe('renderReviewDiff', () => {
  it('拼接多文件 diff', () => {
    expect(renderReviewDiff([file('a', 'DIFF-A'), file('b', 'DIFF-B')])).toBe('DIFF-A\nDIFF-B');
  });

  it('超限截断并标记', () => {
    const rendered = renderReviewDiff([file('a', 'x'.repeat(130_000))]);
    expect(rendered.length).toBeLessThan(130_000);
    expect(rendered).toContain('diff 过长已截断');
  });
});

describe('buildReviewerUserPrompt', () => {
  it('包含审查重点与 diff 围栏', () => {
    const prompt = buildReviewerUserPrompt({ files: [file('a', 'DIFF-A')], focus: '认证' });
    expect(prompt).toContain('审查重点：认证');
    expect(prompt).toContain('```diff');
    expect(prompt).toContain('DIFF-A');
  });

  it('无审查重点时省略该行', () => {
    const prompt = buildReviewerUserPrompt({ files: [file('a', 'DIFF-A')] });
    expect(prompt).not.toContain('审查重点');
  });
});
