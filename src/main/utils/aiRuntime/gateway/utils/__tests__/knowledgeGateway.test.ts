/**
 * @jest-environment node
 */
// info 知识库网关辅助测试：请求归一化 / 摘要映射 / 结果合并

import {
  mergeSearchResults,
  normalizeKnowledgeSearchRequest,
  toKnowledgeBaseSummary,
} from '../knowledgeGateway';

describe('normalizeKnowledgeSearchRequest', () => {
  it('缺省 topK 为 5，query 去除首尾空白', () => {
    expect(normalizeKnowledgeSearchRequest({ query: '  部署文档  ' })).toEqual({
      query: '部署文档',
      topK: 5,
    });
  });

  it('保留显式 knowledgeBaseId 并夹紧 topK', () => {
    expect(normalizeKnowledgeSearchRequest({ query: 'q', knowledgeBaseId: 3, topK: 99 })).toEqual({
      query: 'q',
      knowledgeBaseId: 3,
      topK: 20,
    });
    expect(normalizeKnowledgeSearchRequest({ query: 'q', topK: 0 })).toEqual({ query: 'q', topK: 1 });
  });

  it('拒绝空 query 与非法知识库 id', () => {
    expect(normalizeKnowledgeSearchRequest(null)).toEqual({ error: 'Invalid request body' });
    expect(normalizeKnowledgeSearchRequest({})).toEqual({ error: 'query is required' });
    expect(normalizeKnowledgeSearchRequest({ query: '  ' })).toEqual({ error: 'query is required' });
    expect(normalizeKnowledgeSearchRequest({ query: 'q', knowledgeBaseId: -1 })).toEqual({
      error: 'knowledgeBaseId must be a positive integer',
    });
    expect(normalizeKnowledgeSearchRequest({ query: 'q', knowledgeBaseId: 'abc' })).toEqual({
      error: 'knowledgeBaseId must be a positive integer',
    });
  });

  it('拒绝非数字 topK', () => {
    expect(normalizeKnowledgeSearchRequest({ query: 'q', topK: 'many' })).toEqual({
      error: 'topK must be a number',
    });
  });
});

describe('toKnowledgeBaseSummary', () => {
  it('只暴露对外字段', () => {
    const summary = toKnowledgeBaseSummary({
      id: 1,
      name: '产品文档',
      description: '内部资料',
      rootPath: '/data/docs',
      status: 'ready',
      searchMode: 'hybrid',
      documentCount: 12,
    });
    expect(summary).toEqual({
      id: 1,
      name: '产品文档',
      description: '内部资料',
      rootPath: '/data/docs',
      status: 'ready',
      searchMode: 'hybrid',
      documentCount: 12,
    });
  });
});

describe('mergeSearchResults', () => {
  it('按得分降序合并并截断', () => {
    const merged = mergeSearchResults(
      [{ score: 0.2 }, { score: 0.9 }, { score: 0.5 }, { score: 0.7 }],
      2,
    );
    expect(merged).toEqual([{ score: 0.9 }, { score: 0.7 }]);
  });

  it('不修改入参顺序', () => {
    const input = [{ score: 0.1 }, { score: 0.3 }];
    mergeSearchResults(input, 2);
    expect(input).toEqual([{ score: 0.1 }, { score: 0.3 }]);
  });
});
