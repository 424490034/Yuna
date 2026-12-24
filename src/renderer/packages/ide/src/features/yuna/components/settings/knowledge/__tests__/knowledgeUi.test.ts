// info 知识库设置面板纯工具回归测试
import {
  CHUNK_STRATEGY_LABEL,
  SEARCH_MODE_LABEL,
  formatBytes,
  resolveEmbeddingMode,
} from '../../../../../../../../agent-chat/src/components/settings/knowledge/knowledgeUi';

describe('knowledgeUi 展示映射', () => {
  it('搜索模式与分块策略文案完整', () => {
    expect(SEARCH_MODE_LABEL.hybrid).toBe('混合搜索');
    expect(SEARCH_MODE_LABEL.vector).toBe('向量搜索');
    expect(SEARCH_MODE_LABEL.keyword).toBe('关键词搜索');
    expect(CHUNK_STRATEGY_LABEL.structured).toBe('结构感知');
    expect(CHUNK_STRATEGY_LABEL.delimiter).toBe('分隔符分块');
  });
});

describe('resolveEmbeddingMode 嵌入模式解析', () => {
  it('根据模型前缀区分本地与在线', () => {
    expect(resolveEmbeddingMode(undefined)).toBe('keyword');
    expect(resolveEmbeddingMode('local-embedding/qwen3')).toBe('local');
    expect(resolveEmbeddingMode('openai/text-embedding-3-small')).toBe('online');
  });
});

describe('formatBytes 体积格式化', () => {
  it('按量级输出 B/KB/MB', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
  });
});
