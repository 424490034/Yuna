/**
 * conventionalCommitCore 测试 — 提示词构建、响应解析、格式化与启发式类型推断
 */
import {
  buildCommitMessagePrompt,
  formatCommitMessage,
  inferCommitTypeFromDiff,
  parseCommitMessageResponse,
  COMMIT_DIFF_MAX_CHARS,
} from '../conventionalCommitCore';

/** 判定文本是否含孤立代理项（截断产生的半字符） */
function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return true;
      }
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

describe('buildCommitMessagePrompt', () => {
  it('diff 包进边界标签且规范七类型成文', () => {
    const prompt = buildCommitMessagePrompt('diff --git a/x.ts b/x.ts');
    expect(prompt).toContain('<git_diff>');
    expect(prompt).toContain('diff --git a/x.ts b/x.ts');
    expect(prompt).toContain('feat: 新功能');
    expect(prompt).toContain('type(scope): 中文描述');
  });

  it('超长 diff 截断至上限', () => {
    const prompt = buildCommitMessagePrompt('x'.repeat(COMMIT_DIFF_MAX_CHARS + 4000));
    // info 截断后正文 12k + 固定提示词段（规范成文约 0.5k），总量有界即可
    expect(prompt.length).toBeLessThan(COMMIT_DIFF_MAX_CHARS + 1000);
    expect(prompt).toContain('diff 超长部分已省略');
  });

  it('超长 diff 的 emoji 卡在边界时不产生半字符', () => {
    const text = `${'x'.repeat(COMMIT_DIFF_MAX_CHARS - 1)}😀${'y'.repeat(100)}`;
    const prompt = buildCommitMessagePrompt(text);
    expect(prompt).toContain('diff 超长部分已省略');
    expect(hasLoneSurrogate(prompt)).toBe(false);
    // info 码点安全截断按完整字符保留，边界处的 emoji 不被切半
    expect(prompt).toContain('😀');
  });
});

describe('parseCommitMessageResponse', () => {
  it('标准行解析（含 scope）', () => {
    expect(parseCommitMessageResponse('feat(chat): 支持多源并行搜索')).toEqual({
      type: 'feat',
      scope: 'chat',
      description: '支持多源并行搜索',
    });
  });

  it('无 scope 与多余前缀噪声容忍', () => {
    expect(parseCommitMessageResponse('好的：\nfix: 修复登录崩溃')).toEqual({
      type: 'fix',
      description: '修复登录崩溃',
    });
  });

  it('尾部句号剥除；非法类型返回 null', () => {
    expect(parseCommitMessageResponse('docs: 补充说明。')?.description).toBe('补充说明');
    expect(parseCommitMessageResponse('update: 随意类型')).toBeNull();
    expect(parseCommitMessageResponse('没有有效行')).toBeNull();
  });
});

describe('formatCommitMessage', () => {
  it('scope 缺省省略括号', () => {
    expect(
      formatCommitMessage({ type: 'test', description: '补齐压缩核心用例' }),
    ).toBe('test: 补齐压缩核心用例');
    expect(
      formatCommitMessage({ type: 'feat', scope: 'web', description: '多源搜索' }),
    ).toBe('feat(web): 多源搜索');
  });

  it('CJK 与 emoji 描述逐字保留', () => {
    expect(
      formatCommitMessage({ type: 'fix', scope: 'chat', description: '修复😀与中文' }),
    ).toBe('fix(chat): 修复😀与中文');
  });

  it('空 scope 显式省略括号', () => {
    expect(formatCommitMessage({ type: 'docs', scope: '', description: '补充说明' })).toBe(
      'docs: 补充说明',
    );
  });
});

describe('inferCommitTypeFromDiff', () => {
  const fileDiff = (path: string, body: string) =>
    `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${body}`;

  it('全部测试文件 → test', () => {
    const diff = [
      fileDiff('src/__tests__/a.test.ts', '+it("x", () => {});'),
      fileDiff('src/b.spec.ts', '+it("y", () => {});'),
    ].join('\n');
    expect(inferCommitTypeFromDiff(diff)).toBe('test');
  });

  it('全部文档 → docs', () => {
    expect(
      inferCommitTypeFromDiff(fileDiff('docs/guide.md', '+## 新章节')),
    ).toBe('docs');
  });

  it('全部配置/锁文件（无代码）→ chore', () => {
    const diff = [
      fileDiff('package.json', '+  "a": 1'),
      fileDiff('pnpm-lock.yaml', '+  dep: 1'),
    ].join('\n');
    expect(inferCommitTypeFromDiff(diff)).toBe('chore');
  });

  it('纯新增代码行 → feat', () => {
    expect(
      inferCommitTypeFromDiff(fileDiff('src/new.ts', '+export const a = 1;')),
    ).toBe('feat');
  });

  it('含删除代码行 → refactor', () => {
    const diff = fileDiff('src/x.ts', '-const a = 1;\n+const a = 2;');
    expect(inferCommitTypeFromDiff(diff)).toBe('refactor');
  });

  it('无文件路径（空 diff）→ refactor 兜底', () => {
    expect(inferCommitTypeFromDiff('')).toBe('refactor');
  });
});
