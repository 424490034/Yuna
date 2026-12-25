/**
 * knowledgeToolOpsCore 单测：参数校验、文本匹配、目录树与分页读取纯函数。
 */
import {
  buildKnowledgeTree,
  compileTextMatcher,
  paginateKnowledgeContent,
  parseBaseRef,
  readOptionalIntArg,
  readStringArg,
  truncateText,
} from '../knowledgeToolOpsCore';
import type { AIKnowledgeItem } from '../../../../../nodeServer/types/ai/knowledgeType';

// info 构造知识项
function makeItem(overrides: Partial<AIKnowledgeItem>): AIKnowledgeItem {
  return {
    id: 'item-1',
    baseId: 1,
    type: 'file',
    path: 'ops/docker.md',
    name: 'docker.md',
    status: 'completed',
    chunkCount: 2,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('knowledgeToolOpsCore', () => {
  it('字符串与整数参数校验', () => {
    expect(readStringArg({ query: '  部署端口  ' }, 'query', 1, 100)).toBe('部署端口');
    expect(() => readStringArg({}, 'query')).toThrow(/必须是字符串/);
    expect(() => readStringArg({ query: '   ' }, 'query')).toThrow(/不能为空/);
    expect(() => readStringArg({ query: 'x'.repeat(11) }, 'query', 1, 10)).toThrow(/长度/);
    expect(readOptionalIntArg({}, 'limit', 1, 10, 5)).toBe(5);
    expect(readOptionalIntArg({ limit: 3 }, 'limit', 1, 10, 5)).toBe(3);
    expect(() => readOptionalIntArg({ limit: 1.5 }, 'limit', 1, 10, 5)).toThrow(/整数/);
    expect(() => readOptionalIntArg({ limit: 11 }, 'limit', 1, 10, 5)).toThrow(/1–10/);
  });

  it('知识库引用解析支持 ID 数字与名称字符串', () => {
    expect(parseBaseRef({ base: 12 })).toBe('12');
    expect(parseBaseRef({ base: ' 部署规范 ' })).toBe('部署规范');
    expect(() => parseBaseRef({ base: '' })).toThrow(/ID 或名称/);
    expect(() => parseBaseRef({ base: 0 })).toThrow(/ID 或名称/);
  });

  it('文本匹配器支持关键词大小写与正则，非法正则报错', () => {
    const keyword = compileTextMatcher('Docker', false, false);
    expect(keyword('ops/docker.md')).toBe(true);
    const sensitive = compileTextMatcher('Docker', false, true);
    expect(sensitive('ops/docker.md')).toBe(false);
    const regex = compileTextMatcher('^ops/.*\\.md$', true, false);
    expect(regex('ops/docker.md')).toBe(true);
    expect(() => compileTextMatcher('([a-z', true, false)).toThrow(/无效的正则表达式/);
  });

  it('目录树按路径分层构建', () => {
    const tree = buildKnowledgeTree([
      makeItem({ id: 'i1', path: 'ops/docker.md' }),
      makeItem({ id: 'i2', path: 'ops/k8s/deploy.md', name: 'deploy.md' }),
      makeItem({ id: 'i3', path: 'readme.md', name: 'readme.md' }),
    ]);
    expect(tree.map((node) => node.name)).toEqual(['ops', 'readme.md']);
    const ops = tree[0];
    expect(ops?.type).toBe('directory');
    expect(ops?.children?.map((node) => node.name)).toEqual(['docker.md', 'k8s']);
    const k8s = ops?.children?.find((node) => node.name === 'k8s');
    expect(k8s?.children?.[0]).toMatchObject({ type: 'item', itemId: 'i2', path: 'ops/k8s/deploy.md' });
  });

  it('分页读取支持关键词行过滤与页码截断', () => {
    const content = `${'a'.repeat(8000)}${'b'.repeat(8000)}`;
    const page1 = paginateKnowledgeContent(content, 1);
    expect(page1).toMatchObject({ page: 1, totalPages: 2, hasNext: true });
    expect(page1.content).toHaveLength(8000);
    const page2 = paginateKnowledgeContent(content, 2);
    expect(page2).toMatchObject({ page: 2, hasNext: false });
    expect(paginateKnowledgeContent(content, 99).page).toBe(2);
    const filtered = paginateKnowledgeContent('keep me\nskip me\nKEEP also', 1, 'keep');
    expect(filtered.content).toBe('keep me\nKEEP also');
    expect(truncateText('a   b\n c', 3)).toBe('a b…');
  });
});
