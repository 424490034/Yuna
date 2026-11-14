/**
 * minimizer git 命令级语义单测 — 统计含 Bin/纯重命名/模式变更、
 * untracked 按缩进判定、16KB 内原样保留。
 */

import { applyFilter } from '../minimizer/filters';

/** 二进制 + 纯重命名 + 模式变更的 diff 补丁 */
function mixedPatch(): string {
  const filler = Array.from({ length: 40 }, (_, index) => `+ added line ${index}`).join('\n');
  return [
    'diff --git a/src/readme.md b/src/readme.md',
    'old mode 100644',
    'new mode 100755',
    'diff --git a/assets/logo.png b/assets/logo.png',
    'Binary files a/assets/logo.png and b/assets/logo.png differ',
    'diff --git a/src/old.ts b/src/new.ts',
    'similarity index 100%',
    'rename from src/old.ts',
    'rename to src/new.ts',
    'diff --git a/src/app.ts b/src/app.ts',
    '--- a/src/app.ts',
    '+++ b/src/app.ts',
    '@@ -1,3 +1,43 @@',
    filler,
    `+${'padding '.repeat(2_500)}`,
    '',
  ].join('\n');
}

describe('git diff 命令级语义', () => {
  it('统计包含 Bin、纯重命名与模式变更', () => {
    const out = applyFilter({ program: 'git', subcommand: 'diff', command: 'git diff' }, mixedPatch(), 0);
    expect(out.changed).toBe(true);
    expect(out.text).toContain('Bin');
    expect(out.text).toContain('renamed');
    expect(out.text).toContain('mode 100644 → 100755');
  });

  it('16KB 以内的普通 diff 补丁原样保留', () => {
    const patch = `diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,2 @@\n-old\n+new\n context\n${'x'.repeat(1_200)}`;
    const out = applyFilter({ program: 'git', subcommand: 'diff', command: 'git diff' }, patch, 0);
    expect(out.changed).toBe(false);
    expect(out.text).toBe(patch);
  });
});

describe('git status 命令级语义', () => {
  it('untracked 按缩进判定并计数', () => {
    const lines = [
      'On branch main',
      'Changes not staged for commit:',
      '  modified:   src/app.ts',
      'Untracked files:',
      '  (use "git add <file>..." to include in what will be committed)',
      '  src/one.ts',
      '  src/two.ts',
      'nothing added to commit but untracked files present',
      '',
    ];
    const input = `${lines.join('\n')}${'filler\n'.repeat(200)}`;
    const out = applyFilter({ program: 'git', subcommand: 'status', command: 'git status' }, input, 0);
    expect(out.changed).toBe(true);
    expect(out.text).toContain('untracked 2');
    expect(out.text).toContain('M src/app.ts');
    expect(out.text).not.toContain('(use "git add');
  });
});

describe('jq / ssh 16KB 内原样保留', () => {
  it('ssh 输出不超过 16KB 时不压缩', () => {
    const input = `${'line\n'.repeat(400)}`;
    const out = applyFilter({ program: 'ssh', command: 'ssh host tail app.log' }, input, 0);
    expect(out.changed).toBe(false);
    expect(out.text).toBe(input);
  });
});
