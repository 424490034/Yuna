/**
 * reviewOrchestrationCore.test — review 任务编排提示纯核心测试。
 * 覆盖改动统计、表格/排除渲染、分发指引、分组骨架与三种提示构建。
 */

import {
  sumReviewChanges,
  deriveFileExt,
  renderChangedFilesTable,
  renderExcludedFiles,
  buildReviewDistributionGuidelines,
  planReviewAgentGroups,
  buildReviewOrchestrationPrompt,
  buildCustomReviewPrompt,
  buildHeadlessReviewPrompt,
  type ReviewFileEntry,
} from './reviewOrchestrationCore';

/** 构造改动文件条目 */
function file(path: string, linesAdded: number, linesRemoved: number, ext?: string): ReviewFileEntry {
  return { path, linesAdded, linesRemoved, ext };
}

describe('sumReviewChanges', () => {
  it('累加新增与删除行数', () => {
    expect(sumReviewChanges([file('a.ts', 3, 1), file('b.ts', 2, 4)])).toEqual({
      totalAdded: 5,
      totalRemoved: 5,
    });
  });

  it('负数按 0 计且空数组归零', () => {
    expect(sumReviewChanges([file('a.ts', -2, -1)])).toEqual({ totalAdded: 0, totalRemoved: 0 });
    expect(sumReviewChanges([])).toEqual({ totalAdded: 0, totalRemoved: 0 });
  });
});

describe('deriveFileExt', () => {
  it('取扩展名并转小写', () => {
    expect(deriveFileExt('src/App.TSX')).toBe('tsx');
    expect(deriveFileExt('src\\win\\a.cpp')).toBe('cpp');
  });

  it('无扩展名、点文件与结尾点回落 file', () => {
    expect(deriveFileExt('Makefile')).toBe('file');
    expect(deriveFileExt('src/.gitignore')).toBe('file');
    expect(deriveFileExt('src/weird.')).toBe('file');
  });
});

describe('renderChangedFilesTable', () => {
  it('空列表给出占位文案', () => {
    expect(renderChangedFilesTable([])).toBe('_No files to review._');
  });

  it('显式扩展名优先，缺省由路径推导', () => {
    const table = renderChangedFilesTable([file('src/a.ts', 2, 1), file('src/b.py', 0, 3, 'py')]);
    expect(table).toContain('| File | +/- | Type |');
    expect(table).toContain('| src/a.ts | +2/-1 | ts |');
    expect(table).toContain('| src/b.py | +0/-3 | py |');
  });
});

describe('renderExcludedFiles', () => {
  it('空列表返回空串', () => {
    expect(renderExcludedFiles([])).toBe('');
  });

  it('渲染路径、行数与原因', () => {
    const text = renderExcludedFiles([{ path: 'dist/a.js', linesAdded: 5, linesRemoved: 2, reason: 'build artifact' }]);
    expect(text).toContain('`dist/a.js` (+5/-2)');
    expect(text).toContain('build artifact');
  });
});

describe('buildReviewDistributionGuidelines', () => {
  it('单 agent 明确只建一个任务', () => {
    const text = buildReviewDistributionGuidelines({ agentCount: 1 });
    expect(text).toContain('Create exactly **1 reviewer task**');
    expect(text).not.toContain('Group files by locality');
  });

  it('多 agent 广播数量并给出 locality 骨架', () => {
    const text = buildReviewDistributionGuidelines({ agentCount: 3, multiAgent: true });
    expect(text).toContain('Spawn **3 reviewer agents** in parallel');
    expect(text).toContain('Same directory/module');
    expect(text).toContain('Tests with their implementation files');
  });

  it('非法 agentCount 回落 1', () => {
    expect(buildReviewDistributionGuidelines({ agentCount: 0 })).toContain('**1 reviewer task**');
  });

  it('toolHint 覆盖派发工具首行（本仓 TaskCreate）', () => {
    const text = buildReviewDistributionGuidelines({
      agentCount: 1,
      toolHint: 'Use the `TaskCreate` tool with a `tasks` array.',
    });
    expect(text.startsWith('Use the `TaskCreate` tool with a `tasks` array.')).toBe(true);
    expect(text).not.toContain('Use the `task` tool');
  });
});

describe('planReviewAgentGroups', () => {
  it('空输入返回空数组', () => {
    expect(planReviewAgentGroups([], 2)).toEqual([]);
  });

  it('同目录文件归入同一组且不丢文件', () => {
    const files = [
      file('src/x/a.ts', 10, 2),
      file('src/x/a.test.ts', 4, 0),
      file('src/y/b.ts', 1, 1),
      file('src/z/c.ts', 1, 1),
    ];
    const groups = planReviewAgentGroups(files, 2);
    expect(groups.length).toBe(2);
    const totalFiles = groups.reduce((sum, group) => sum + group.files.length, 0);
    expect(totalFiles).toBe(files.length);
    const holder = groups.find((group) => group.files.some((item) => item.path === 'src/x/a.ts'));
    expect(holder?.files.some((item) => item.path === 'src/x/a.test.ts')).toBe(true);
  });

  it('agent 数超过目录数时分组数不超过目录数', () => {
    const groups = planReviewAgentGroups([file('a/one.ts', 1, 0), file('b/two.ts', 1, 0)], 5);
    expect(groups.length).toBe(2);
    expect(groups.map((group) => group.label)).toEqual(['agent-1', 'agent-2']);
  });
});

describe('buildReviewOrchestrationPrompt', () => {
  it('非 skipDiff 输出模式、统计、表格、分发与原始 diff', () => {
    const prompt = buildReviewOrchestrationPrompt({
      files: [file('src/a.ts', 3, 1)],
      excluded: [{ path: 'dist/a.js', linesAdded: 1, linesRemoved: 0, reason: 'generated' }],
      agentCount: 2,
      diffRaw: 'diff --git a/src/a.ts b/src/a.ts',
    });
    expect(prompt).toContain('### Mode');
    expect(prompt).toContain('changed files');
    expect(prompt).toContain('### Changed Files (1 files, +3/-1 lines)');
    expect(prompt).toContain('| src/a.ts | +3/-1 | ts |');
    expect(prompt).toContain('### Excluded Files (1)');
    expect(prompt).toContain('Group files by locality');
    expect(prompt).toContain('### Diff');
    expect(prompt).toContain('<diff>');
    expect(prompt).toContain('diff --git a/src/a.ts b/src/a.ts');
    expect(prompt).toContain('NEVER re-run git diff');
  });

  it('skipDiff 输出逐文件预览并按行数截断', () => {
    const prompt = buildReviewOrchestrationPrompt({
      files: [{ path: 'src/a.ts', linesAdded: 0, linesRemoved: 0, hunksPreview: 'l1\nl2\nl3' }],
      agentCount: 2,
      skipDiff: true,
      linesPerFile: 2,
      diffInstruction: 'Use previews only',
      contextInstruction: 'Read minimal context',
    });
    expect(prompt).toContain('### Diff Previews');
    expect(prompt).toContain('Showing first ~2 lines per file');
    expect(prompt).toContain('#### src/a.ts');
    expect(prompt).toContain('l1\nl2\n... (truncated)');
    expect(prompt).toContain('Use previews only');
    expect(prompt).toContain('Read minimal context');
    expect(prompt).not.toContain('<diff>');
  });

  it('追加额外指令且缺省模式标签回落 changed files', () => {
    const prompt = buildReviewOrchestrationPrompt({
      files: [],
      agentCount: 1,
      additionalInstructions: '  关注并发安全  ',
    });
    expect(prompt).toContain('_No files to review._');
    expect(prompt).toContain('### Additional Instructions');
    expect(prompt).toContain('关注并发安全');
    expect(prompt).not.toContain('### Excluded Files');
  });
});

describe('buildCustomReviewPrompt', () => {
  it('单 reviewer 且携带自定义指令', () => {
    const prompt = buildCustomReviewPrompt({ instructions: ' 检查错误处理 ' });
    expect(prompt).toContain('Mode: custom instructions.');
    expect(prompt).toContain('Create exactly **1 reviewer task**');
    expect(prompt).toContain('## Custom Instructions');
    expect(prompt).toContain('检查错误处理');
  });
});

describe('buildHeadlessReviewPrompt', () => {
  it('缺省无 focus 段', () => {
    const prompt = buildHeadlessReviewPrompt();
    expect(prompt).toContain('Mode: headless review request.');
    expect(prompt).not.toContain('Focus:');
  });

  it('带 focus 时输出聚焦段', () => {
    const prompt = buildHeadlessReviewPrompt({ focus: ' 登录流程 ' });
    expect(prompt).toContain('Focus: 登录流程');
  });
});
