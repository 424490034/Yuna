/**
 * contextFiles 单测：上下文文件 scope 去重与段落包含去重。
 * 覆盖：user 唯一、project 每深度一份、additive 旁挂、depth 排序、连续子序列包含判定、围栏豁免。
 */
import {
  contextFileScopeKey,
  dedupeAlwaysApplyRules,
  dedupeContainedContextFiles,
  dedupeContextFilesByScope,
  dedupePromptSource,
  sortContextFilesByDepth,
  splitComparablePromptBlocks,
  type ContextFile,
} from '../contextFiles';
import * as path from 'node:path';

/** 构造上下文文件条目 */
function makeFile(overrides: Partial<ContextFile> & { path: string; content: string }): ContextFile {
  return {
    level: 'project',
    _source: { provider: 'project', path: overrides.path },
    ...overrides,
  };
}

describe('contextFileScopeKey scope 去重键', () => {
  it('user 级统一为全局唯一键', () => {
    expect(contextFileScopeKey(makeFile({ path: '/h/AGENTS.md', content: 'x', level: 'user' }))).toBe('user');
  });

  it('project 级按深度一份（depth 缺省视作 0）', () => {
    expect(contextFileScopeKey(makeFile({ path: '/r/AGENTS.md', content: 'x', depth: 0 }))).toBe('project:0');
    expect(contextFileScopeKey(makeFile({ path: '/p/AGENTS.md', content: 'x', depth: 2 }))).toBe('project:2');
    expect(contextFileScopeKey(makeFile({ path: '/p/AGENTS.md', content: 'x' }))).toBe('project:0');
  });

  it('负深度钳制到 0（配置子目录内文件与祖先同 scope）', () => {
    expect(contextFileScopeKey(makeFile({ path: '/r/.claude/AGENTS.md', content: 'x', depth: -1 }))).toBe('project:0');
  });

  it('additive 条目不竞争 scope（键携带解析后的绝对路径）', () => {
    const additive = makeFile({ path: '/r/AGENTS.local.md', content: 'x', depth: 0, additive: true });
    // info 键内路径经 resolve 绝对化（与去重比较口径一致）
    expect(contextFileScopeKey(additive)).toBe(`project:0:additive:${path.resolve(additive.path)}`);
  });
});

describe('dedupeContextFilesByScope 同 scope 遮蔽', () => {
  it('同 scope 后到条目被遮蔽（调用方按优先级序传入）', () => {
    const files = [
      makeFile({ path: '/a/AGENTS.md', content: 'high', depth: 0 }),
      makeFile({ path: '/b/AGENTS.md', content: 'low', depth: 0 }),
    ];
    expect(dedupeContextFilesByScope(files).map((f) => f.content)).toEqual(['high']);
  });

  it('不同深度并存（monorepo 多层 AGENTS.md 场景）', () => {
    const files = [
      makeFile({ path: '/r/AGENTS.md', content: 'root', depth: 0 }),
      makeFile({ path: '/r/packages/ide/AGENTS.md', content: 'ide', depth: 2 }),
    ];
    expect(dedupeContextFilesByScope(files)).toHaveLength(2);
  });

  it('additive 与主文件并存而非互斥', () => {
    const files = [
      makeFile({ path: '/r/AGENTS.md', content: 'main', depth: 0 }),
      makeFile({ path: '/r/AGENTS.local.md', content: 'local', depth: 0, additive: true }),
    ];
    expect(dedupeContextFilesByScope(files).map((f) => f.content)).toEqual(['main', 'local']);
  });

  it('user 级多来源仅保留首个', () => {
    const files = [
      makeFile({ path: '/h/AGENTS.md', content: 'u1', level: 'user' }),
      makeFile({ path: '/h/CLAUDE.md', content: 'u2', level: 'user' }),
    ];
    expect(dedupeContextFilesByScope(files).map((f) => f.content)).toEqual(['u1']);
  });
});

describe('sortContextFilesByDepth depth 排序', () => {
  it('深度降序（离 cwd 越远越靠前），缺省深度视作最近', () => {
    const files = [
      makeFile({ path: '/r/AGENTS.md', content: '0', depth: 0 }),
      makeFile({ path: '/x/AGENTS.md', content: 'near' }),
      makeFile({ path: '/r/a/AGENTS.md', content: '1', depth: 1 }),
    ];
    expect(sortContextFilesByDepth(files).map((f) => f.content)).toEqual(['1', '0', 'near']);
  });

  it('等深保持调用方原序（稳定排序）', () => {
    const files = [
      makeFile({ path: '/r/first.md', content: 'first', depth: 1 }),
      makeFile({ path: '/r/second.md', content: 'second', depth: 1 }),
    ];
    expect(sortContextFilesByDepth(files).map((f) => f.content)).toEqual(['first', 'second']);
  });
});

describe('splitComparablePromptBlocks 段落切分', () => {
  it('按空行分段并丢弃空段', () => {
    expect(splitComparablePromptBlocks('a\n\nb')).toEqual(['a', 'b']);
  });

  it('围栏代码块内空行不切分', () => {
    const content = 'text\n\n```js\nf();\n\nstill();\n```\n\ntail';
    expect(splitComparablePromptBlocks(content)).toEqual(['text', '```js\nf();\n\nstill();\n```', 'tail']);
  });

  it('空内容返回空数组', () => {
    expect(splitComparablePromptBlocks('')).toEqual([]);
    expect(splitComparablePromptBlocks(null)).toEqual([]);
    expect(splitComparablePromptBlocks(undefined)).toEqual([]);
  });
});

describe('dedupeContainedContextFiles 段落包含去重', () => {
  it('被权威文件完整包含的副本剔除（连续子序列判定）', () => {
    const files = [
      makeFile({ path: '/r/AGENTS.md', content: '共享段落一\n\n共享段落二', depth: 0 }),
      makeFile({ path: '/r/a/AGENTS.md', content: '共享段落一', depth: 1 }),
    ];
    const kept = dedupeContainedContextFiles(files);
    expect(kept.map((f) => f.path)).toEqual(['/r/AGENTS.md']);
  });

  it('包含判定要求连续子序列（穿插段落不剔除）', () => {
    const files = [
      makeFile({ path: '/r/AGENTS.md', content: 'A\n\nB\n\nC', depth: 0 }),
      makeFile({ path: '/r/a/AGENTS.md', content: 'A\n\nC', depth: 1 }),
    ];
    expect(dedupeContainedContextFiles(files)).toHaveLength(2);
  });

  it('深度排序保证更权威文件后判定（近 cwd 文件胜出）', () => {
    const files = [
      makeFile({ path: '/r/a/AGENTS.md', content: '共享正文', depth: 1 }),
      makeFile({ path: '/r/AGENTS.md', content: '共享正文', depth: 0 }),
    ];
    const kept = dedupeContainedContextFiles(files);
    expect(kept.map((f) => f.path)).toEqual(['/r/AGENTS.md']);
  });

  it('围栏内的重复段落不参与包含判定（示例非指令）', () => {
    const files = [
      makeFile({ path: '/r/AGENTS.md', content: '说明\n\n```js\n共享正文\n```', depth: 0 }),
      makeFile({ path: '/r/a/AGENTS.md', content: '共享正文', depth: 1 }),
    ];
    expect(dedupeContainedContextFiles(files)).toHaveLength(2);
  });
});

describe('dedupeAlwaysApplyRules / dedupePromptSource', () => {
  it('恒注入规则正文被任一外部源包含时剔除', () => {
    const rules = [
      { name: 'dup', content: '共享段落一\n\n共享段落二', path: '/r/a.md' },
      { name: 'uniq', content: '独有正文', path: '/r/b.md' },
    ];
    const kept = dedupeAlwaysApplyRules(rules, ['前言\n\n共享段落一\n\n共享段落二']);
    expect(kept.map((r) => r.name)).toEqual(['uniq']);
  });

  it('无外部源时全量保留', () => {
    const rules = [{ name: 'r', content: '正文', path: '/r/a.md' }];
    expect(dedupeAlwaysApplyRules(rules, [])).toHaveLength(1);
    expect(dedupeAlwaysApplyRules(undefined, [])).toEqual([]);
  });

  it('dedupePromptSource 自身被其他源包含时置空', () => {
    expect(dedupePromptSource('A\n\nB', ['A\n\nB\n\nC'])).toBe('');
    expect(dedupePromptSource('独有', ['A'])).toBe('独有');
    expect(dedupePromptSource('', ['A'])).toBe('');
  });
});
