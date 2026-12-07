/**
 * commitMapReduceCore 测试 — 阈值判定、分块边界、码点安全与观测解析
 */
import {
  buildMapPrompt,
  formatObservationGroups,
  parseMapObservations,
  shouldMapReduceDiff,
  splitDiffIntoChunks,
  COMMIT_MAP_REDUCE_THRESHOLD_CHARS,
} from '../commitMapReduceCore';

/** 构造最小统一 diff 片段 */
function fileDiff(path: string, body: string): string {
  return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${body}`;
}

/** 判定文本是否含孤立代理项（分块产生的半字符） */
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

describe('shouldMapReduceDiff', () => {
  it('阈值内不走 map-reduce', () => {
    expect(shouldMapReduceDiff('x'.repeat(COMMIT_MAP_REDUCE_THRESHOLD_CHARS))).toBe(false);
  });

  it('超过阈值走 map-reduce', () => {
    expect(shouldMapReduceDiff('x'.repeat(COMMIT_MAP_REDUCE_THRESHOLD_CHARS + 1))).toBe(true);
  });
});

describe('splitDiffIntoChunks', () => {
  it('小 diff 聚合为单块且保留路径', () => {
    const chunks = splitDiffIntoChunks(fileDiff('src/a.ts', '+a'), { maxChunkChars: 1000 });
    expect(chunks).toHaveLength(1);
    expect(chunks[0].filePaths).toEqual(['src/a.ts']);
  });

  it('多文件按块上限拆分且每块有界', () => {
    const diff = Array.from({ length: 5 }, (_, index) =>
      fileDiff(`src/f${index}.ts`, `+${'x'.repeat(400)}`),
    ).join('\n');
    const chunks = splitDiffIntoChunks(diff, { maxChunkChars: 500, maxChunks: 10 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(Array.from(chunk.text).length).toBeLessThanOrEqual(500);
    }
  });

  it('超长单文件按码点切分且不产生半字符', () => {
    const diff = fileDiff('src/big.ts', `+${'😀'.repeat(600)}`);
    const chunks = splitDiffIntoChunks(diff, { maxChunkChars: 400, maxChunks: 10 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(Array.from(chunk.text).length).toBeLessThanOrEqual(400);
      expect(hasLoneSurrogate(chunk.text)).toBe(false);
    }
  });

  it('超过最大块数时合并尾部并控制块数', () => {
    const diff = Array.from({ length: 10 }, (_, index) =>
      fileDiff(`src/f${index}.ts`, `+${'x'.repeat(400)}`),
    ).join('\n');
    const chunks = splitDiffIntoChunks(diff, { maxChunkChars: 300, maxChunks: 3 });
    expect(chunks.length).toBeLessThanOrEqual(3);
  });
});

describe('buildMapPrompt', () => {
  it('包含块文本与观测输出格式', () => {
    const prompt = buildMapPrompt({ index: 0, filePaths: ['src/a.ts'], text: 'diff body' });
    expect(prompt).toContain('diff body');
    expect(prompt).toContain('# <path>');
    expect(prompt).toContain('只输出观测列表');
  });
});

describe('parseMapObservations', () => {
  it('解析逐文件观测并保留空文件标题', () => {
    const groups = parseMapObservations('# src/a.ts\n- 新增缓存\n# src/b.ts\n');
    expect(groups).toEqual([
      { path: 'src/a.ts', observations: ['新增缓存'] },
      { path: 'src/b.ts', observations: [] },
    ]);
  });

  it('无标题时归入无归属组', () => {
    expect(parseMapObservations('- 改动行为')).toEqual([
      { path: '', observations: ['改动行为'] },
    ]);
  });
});

describe('formatObservationGroups', () => {
  it('格式化观测并保留空文件标题', () => {
    const text = formatObservationGroups([
      { path: 'src/a.ts', observations: ['新增缓存'] },
      { path: 'src/b.ts', observations: [] },
    ]);
    expect(text).toContain('# src/a.ts\n- 新增缓存');
    expect(text).toContain('# src/b.ts');
  });
});
