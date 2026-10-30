/**
 * 记忆 LLM 重写核心单测：候选分组、冲突裁决、提示词、解析与规则降级
 */

import {
  selectMemoryRewriteGroups,
  type MemoryFileSnapshot,
} from './memoryRewriteCore';
import {
  buildFallbackMemoryNote,
  buildMemoryRewritePrompt,
  capMemoryRewriteNote,
  mergeMemoryBodiesFallback,
  parseMemoryRewriteResponse,
} from './memoryRewriteTextCore';

/** 构造记忆文件快照 */
function makeFile(
  filename: string,
  title: string,
  body: string,
  overrides: Partial<MemoryFileSnapshot> = {},
): MemoryFileSnapshot {
  return {
    filename,
    title,
    description: `${title} 描述`,
    type: 'project',
    trustTier: 'DERIVED',
    veracity: 'inferred',
    mtimeMs: 1000,
    body,
    ...overrides,
  };
}

describe('记忆 LLM 重写 · 候选分组', () => {
  it('相近主题文件归为一组并选最新文件为目标', () => {
    const groups = selectMemoryRewriteGroups(
      [
        makeFile('old.md', '构建命令', '构建命令: npm run build\n依赖: npm', { mtimeMs: 1000 }),
        makeFile('new.md', '构建命令约定', '构建命令: pnpm run build\n依赖: pnpm', { mtimeMs: 2000 }),
        makeFile('test.md', '测试框架', '单元测试使用 jest', { mtimeMs: 1500 }),
      ],
      { similarity: 0.5 },
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].target.filename).toBe('new.md');
    expect(groups[0].members.map((m) => m.filename).sort()).toEqual(['new.md', 'old.md']);
  });

  it('超过行数上限的单文件进入重写候选', () => {
    const body = Array.from({ length: 30 }, (_, i) => `第 ${i} 行`).join('\n');
    const groups = selectMemoryRewriteGroups([makeFile('long.md', '长记忆', body)], {
      maxLines: 10,
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].reason).toBe('oversized');
  });

  it('无重复且未超限时不产生候选', () => {
    const groups = selectMemoryRewriteGroups(
      [
        makeFile('a.md', '构建命令', '构建命令: pnpm run build'),
        makeFile('b.md', '测试框架', '单元测试使用 jest'),
      ],
      { maxLines: 100 },
    );
    expect(groups).toHaveLength(0);
  });
});

describe('记忆 LLM 重写 · 提示词与解析', () => {
  it('提示词包含冲突裁决规则与成员更新时间', () => {
    const group = selectMemoryRewriteGroups(
      [
        makeFile('old.md', '构建命令', '构建命令: npm run build', { mtimeMs: 1000 }),
        makeFile('new.md', '构建命令约定', '构建命令: pnpm run build', { mtimeMs: 2000 }),
      ],
      { similarity: 0.5 },
    )[0];
    const prompt = buildMemoryRewritePrompt(group, { maxLines: 80, maxChars: 4000 });
    expect(prompt.system).toContain('冲突');
    expect(prompt.system).toContain('最新');
    expect(prompt.prompt).toContain('old.md');
    expect(prompt.prompt).toContain('new.md');
    expect(prompt.prompt).toContain(new Date(2000).toISOString());
  });

  it('解析代码块包裹的 JSON 并裁剪字段', () => {
    const note = parseMemoryRewriteResponse(
      '```json\n{"title":" 构建命令 ","description":" 说明 ","type":"project","content":" 内容 "}\n```',
    );
    expect(note).toEqual({
      title: '构建命令',
      description: '说明',
      type: 'project',
      content: '内容',
    });
  });

  it('非法或空输出返回 null', () => {
    expect(parseMemoryRewriteResponse('not-json')).toBeNull();
    expect(parseMemoryRewriteResponse('{"title":"","content":""}')).toBeNull();
  });
});

describe('记忆 LLM 重写 · 快照凭据脱敏', () => {
  it('快照正文中的凭据替换为占位符（重写模型不见原文）', () => {
    const token = 'ghp_' + 'b'.repeat(36);
    const body = `令牌 ${token} 长期有效\n构建命令: pnpm build`;
    const groups = selectMemoryRewriteGroups([makeFile('creds.md', '凭据记录', body)], {
      maxLines: 1,
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].target.body).not.toContain(token);
    expect(groups[0].target.body).toContain('<secret:GitHubToken>');
  });

  it('旧条目（无占位、无凭据）读取兼容原样保留', () => {
    const body = '第一行普通内容\n第二行普通内容';
    const groups = selectMemoryRewriteGroups([makeFile('old.md', '旧记忆', body)], {
      maxLines: 1,
    });
    expect(groups[0].target.body).toBe(body);
  });
});

describe('记忆 LLM 重写 · 规则降级', () => {
  it('冲突键以最新文件为准且保留不冲突行', () => {
    const group = selectMemoryRewriteGroups(
      [
        makeFile('old.md', '构建命令', '构建命令: npm run build\n旧依赖: npm', { mtimeMs: 1000 }),
        makeFile('new.md', '构建命令约定', '构建命令: pnpm run build\n新依赖: pnpm', { mtimeMs: 2000 }),
      ],
      { similarity: 0.5 },
    )[0];
    const merged = mergeMemoryBodiesFallback(group);
    expect(merged).toContain('构建命令: pnpm run build');
    expect(merged).not.toContain('构建命令: npm run build');
    expect(merged).toContain('旧依赖: npm');
    expect(merged).toContain('新依赖: pnpm');
  });

  it('降级正文受行数与字符上限约束', () => {
    const body = Array.from({ length: 40 }, (_, i) => `第 ${i} 行`).join('\n');
    const group = selectMemoryRewriteGroups([makeFile('long.md', '长记忆', body)], {
      maxLines: 10,
    })[0];
    const note = buildFallbackMemoryNote(group, { maxLines: 10, maxChars: 4000 });
    expect(note.content.split('\n')).toHaveLength(10);
    expect(note.title).toBe('长记忆');
  });

  it('模型输出超限时按行数上限裁剪', () => {
    const content = Array.from({ length: 20 }, (_, i) => `第 ${i} 行`).join('\n');
    const capped = capMemoryRewriteNote(
      { title: '标题', description: '', type: 'project', content },
      { maxLines: 5, maxChars: 4000 },
    );
    expect(capped.content.split('\n')).toHaveLength(5);
  });
});
