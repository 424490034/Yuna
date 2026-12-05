/**
 * @jest-environment node
 */
/**
 * snapcompact 分相接线契约测试
 *
 * 顶层服务无法在 jest 直接加载，按既有范式断言源码契约：
 * - 归档输入/发送投影分相标记与相位间让出；
 * - 读取方视图预检只调用一次并复用账目；
 * - 全量会话重写与压缩落库标记 session.rewrite；
 * - 压缩卡释放量优先采用轮内账目。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 读取源码 */
function readSource(...segments: string[]): string {
  return readFileSync(join(__dirname, ...segments), 'utf8');
}

/** ideChatService 源码（压缩分相与视图预检接线） */
const chatServiceSource = readSource('..', 'ideChatService.ts');
/** chatRpc 源码（压缩落库重写相位与账目接线） */
const chatRpcSource = readSource(
  '..',
  '..',
  '..',
  '..',
  'nodeServer',
  'server',
  'ideAsync',
  'chatRpc.ts',
);
/** 会话 JSONL 源码（整份会话文件重写相位） */
const sessionJsonlSource = readSource('..', '..', 'session', 'sessionJsonlCore.ts');

describe('snapcompact 分相接线', () => {
  it('归档输入构造与发送投影分别归入 compaction.snapcompact 相位', () => {
    expect(chatServiceSource).toContain('COMPACTION_SNAPCOMPACT_PHASE');
    expect(chatServiceSource).toMatch(
      /const snapInput = withLoopPhase\(COMPACTION_SNAPCOMPACT_PHASE/,
    );
    expect(chatServiceSource).toMatch(
      /const snapProjection = withLoopPhase\(COMPACTION_SNAPCOMPACT_PHASE/,
    );
  });

  it('归档请求前后让出事件循环', () => {
    expect(chatServiceSource).toMatch(/await yieldToEventLoop\(\);/);
  });

  it('读取方视图预检只调用一次（复用视图与账目）', () => {
    const occurrences = chatServiceSource.split('preflightSnapcompactReaderView(').length - 1;
    expect(occurrences).toBe(1);
    expect(chatServiceSource).toMatch(/snapPreflight\.view\.summary \?\? anchoredSnapSummary/);
  });

  it('压缩节省账目随压缩结果下发持久层', () => {
    expect(chatServiceSource).toMatch(/buildCompactionSavingsLedger\(/);
    expect(chatServiceSource).toMatch(/snapcompactSavings: snapSavings/);
    expect(chatServiceSource).toMatch(/savings: compacted\.snapcompactSavings/);
  });

  it('持久化前让出事件循环（全量历史重写不在同一同步段）', () => {
    expect(chatServiceSource).toMatch(
      /await yieldToEventLoop\(\);\s*\n\s*const compactLevel = compacted\.level;/,
    );
  });
});

describe('session.rewrite 全量重写标记', () => {
  it('压缩落库重写归入 session.rewrite 相位', () => {
    expect(chatRpcSource).toContain('SESSION_REWRITE_PHASE');
    expect(chatRpcSource).toMatch(/withLoopPhase\(SESSION_REWRITE_PHASE/);
  });

  it('压缩卡释放量优先采用轮内账目（缺失才兜底重算）', () => {
    expect(chatRpcSource).toMatch(/payload\.savings \?\?/);
    expect(chatRpcSource).toMatch(/freedTokens: persistPlan\.savings\.freedTokens/);
  });

  it('整份会话文件序列化归入 session.rewrite 相位', () => {
    expect(sessionJsonlSource).toContain('SESSION_REWRITE_PHASE');
    expect(sessionJsonlSource).toMatch(
      /withLoopPhase\(SESSION_REWRITE_PHASE, \(\) => \{/,
    );
  });
});
