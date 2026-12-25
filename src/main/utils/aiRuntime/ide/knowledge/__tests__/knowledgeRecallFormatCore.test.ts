/**
 * knowledgeRecallFormatCore 单测：挂载库地图与自动召回摘要格式化及字符预算。
 */
import {
  formatAutomaticRecall,
  formatMountCatalog,
} from '../knowledgeRecallFormatCore';
import type { AutoRecallHit, KnowledgeCatalogMount } from '../knowledgeRecallSettingsCore';

// info 构造挂载库条目
function makeMount(overrides: Partial<KnowledgeCatalogMount>): KnowledgeCatalogMount {
  return { knowledgeBaseId: 1, name: '默认库', description: '默认描述', ...overrides };
}

// info 构造自动召回命中
function makeHit(overrides: Partial<AutoRecallHit>): AutoRecallHit {
  return {
    baseId: 1,
    baseName: '部署规范',
    itemId: 'item-1',
    itemName: 'Docker 部署',
    itemPath: 'ops/docker.md',
    chunkId: 'chunk-1',
    normalizedScore: 0.85,
    handle: 'k1.payload.sig',
    snippet: '生产环境统一监听 3080 端口。',
    ...overrides,
  };
}

describe('formatMountCatalog', () => {
  it('无挂载或零预算不输出', () => {
    expect(formatMountCatalog([], 6000)).toBe('');
    expect(formatMountCatalog([makeMount({})], 0)).toBe('');
  });

  it('按名称稳定排序并包含检索协议与库条目', () => {
    const text = formatMountCatalog(
      [
        makeMount({ knowledgeBaseId: 2, name: 'Beta 库', description: '  生产   部署  ' }),
        makeMount({ knowledgeBaseId: 1, name: 'Alpha 库', description: '' }),
      ],
      6000,
    );
    expect(text).toContain('Knowledge-first retrieval protocol:');
    expect(text).toContain('- Alpha 库 [1] (recall): General-purpose knowledge');
    expect(text).toContain('- Beta 库 [2] (recall): 生产 部署');
    expect(text.indexOf('Alpha 库')).toBeLessThan(text.indexOf('Beta 库'));
    // info 两次生成字节一致
    expect(text).toBe(
      formatMountCatalog(
        [
          makeMount({ knowledgeBaseId: 2, name: 'Beta 库', description: '  生产   部署  ' }),
          makeMount({ knowledgeBaseId: 1, name: 'Alpha 库', description: '' }),
        ],
        6000,
      ),
    );
  });

  it('超出预算截断并提示剩余库数量', () => {
    const longDesc = '很长的描述'.repeat(120);
    const mounts = Array.from({ length: 8 }, (_, index) =>
      makeMount({ knowledgeBaseId: index + 1, name: `库-${index + 1}`, description: longDesc }),
    );
    const text = formatMountCatalog(mounts, 2200);
    expect(text.length).toBeLessThanOrEqual(2200);
    expect(text).toContain('additional mounted base(s) remain discoverable with knowledge_base_search.');
    expect(text).not.toContain('- 库-8');
  });
});

describe('formatAutomaticRecall', () => {
  it('无命中不输出', () => {
    expect(formatAutomaticRecall([], 5000)).toBe('');
  });

  it('包含说明、库名、知识项、分数、句柄与读取指引，并截断长片段', () => {
    const text = formatAutomaticRecall(
      [
        makeHit({ snippet: '片段'.repeat(400) }),
        makeHit({ baseId: 2, baseName: '前端指南', itemId: 'item-2', chunkId: 'chunk-2', handle: 'k1.b.s' }),
      ],
      5000,
    );
    expect(text).toContain('[Automatically retrieved knowledge for the current user request]');
    expect(text).toContain('knowledgeBaseId=1');
    expect(text).toContain('itemId=item-1');
    expect(text).toContain('chunkId=chunk-1');
    expect(text).toContain('score=0.850');
    expect(text).toContain('handle=k1.payload.sig');
    expect(text).toContain('Read full document: knowledge(action=call, tool=knowledge_read, arguments={handle})');
    expect(text).toContain('…');
    expect(text).toContain('前端指南');
  });

  it('预算不足时保证输出不超过 maxChars', () => {
    const hits = [makeHit({}), makeHit({ chunkId: 'chunk-2' }), makeHit({ chunkId: 'chunk-3' })];
    const tight = formatAutomaticRecall(hits, 600);
    expect(tight.length).toBeLessThanOrEqual(600);
    const normal = formatAutomaticRecall(hits, 5000);
    expect(normal.length).toBeLessThanOrEqual(5000);
    expect(normal).toContain('chunkId=chunk-3');
  });
});
