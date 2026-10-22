/**
 * 下一轮内核件单测（上下文侧）：追加日志 / 压缩切点 / 原生压缩客户端 / 前缀切分
 */
import { AppendOnlyLog } from '../contextEntries/appendOnlyLogCore';
import { findCutPoint } from '../contextEntries/cutPointCore';
import { migrateContextEntries } from '../contextEntries/migration';
import {
  buildAnthropicCompactionRequest,
  classifyCompactionFailure,
  executeAnthropicCompaction,
  parseCompactionResponse,
  type CompactionFetchImpl,
} from '../nativeCompaction/anthropicCompactionClientCore';
import {
  isByteIdentical,
  replaySignedBlocks,
  splitCompactionPrefix,
} from '../nativeCompaction/anthropicCompactionPrefixCore';

describe('追加式上下文日志', () => {
  it('首次同步全量追加，尾部追加只增不改', () => {
    const log = new AppendOnlyLog();
    const first = log.sync([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]);
    expect(first.appended).toBe(2);
    expect(first.prefixPreserved).toBe(true);
    const second = log.sync([
      { role: 'user', content: 'a' },
      { role: 'assistant', content: 'b' },
      { role: 'user', content: 'c' },
    ]);
    expect(second.rewroteFrom).toBe(2);
    expect(second.appended).toBe(1);
    expect(second.dropped).toBe(0);
  });

  it('中间内容变化时回退到最长稳定前缀', () => {
    const log = new AppendOnlyLog();
    log.sync([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]);
    const rewritten = log.sync([
      { role: 'user', content: 'a' },
      { role: 'assistant', content: 'b2' },
    ]);
    expect(rewritten.rewroteFrom).toBe(1);
    expect(rewritten.dropped).toBe(1);
    expect(rewritten.prefixPreserved).toBe(false);
  });

  it('同身份且未失效的消息摘要复用', () => {
    const log = new AppendOnlyLog();
    const message = { role: 'user', content: 'x' };
    log.sync([message]);
    expect(log.read()).toHaveLength(1);
    log.sync([message]);
    expect(log.read()).toHaveLength(1);
  });
});

describe('压缩切点', () => {
  /** 构造等长消息序列 */
  function makeEntries(count: number) {
    return migrateContextEntries(
      Array.from({ length: count }, (_, index) => ({
        id: `e${index}`,
        timestamp: 1000 + index,
        kind: 'message',
        role: index % 2 === 0 ? 'user' : 'assistant',
        content: 'x'.repeat(400),
      })),
    );
  }

  it('保留预算内全部保留', () => {
    const result = findCutPoint({ entries: makeEntries(4), keepRecentTokens: 100_000 });
    expect(result.cutIndex).toBe(0);
  });

  it('超预算时切在轮次起点', () => {
    const entries = makeEntries(6);
    const result = findCutPoint({ entries, keepRecentTokens: 300 });
    expect(result.cutIndex).toBeGreaterThan(0);
    const firstKept = result.firstKeptEntryId ? entries.find((entry) => entry.id === result.firstKeptEntryId) : undefined;
    expect(firstKept?.kind).toBe('message');
    if (firstKept?.kind === 'message') {
      expect(firstKept.role).toBe('user');
    }
  });

  it('预算为零时全部压缩', () => {
    expect(findCutPoint({ entries: makeEntries(3), keepRecentTokens: 0 }).cutIndex).toBe(3);
  });

  it('空条目返回零切点', () => {
    expect(findCutPoint({ entries: [], keepRecentTokens: 100 }).cutIndex).toBe(0);
  });
});

describe('原生压缩客户端', () => {
  const baseInput = {
    baseUrl: 'https://api.anthropic.com',
    apiKey: 'k',
    model: 'claude-opus-4-6',
    messages: [{ role: 'user', content: 'hi' }],
  };

  it('请求带 beta 头与版本头', () => {
    const request = buildAnthropicCompactionRequest(baseInput);
    expect(request.headers['anthropic-beta']).toContain('compact');
    expect(request.headers['anthropic-version']).toBeTruthy();
    expect(JSON.parse(request.body).model).toBe('claude-opus-4-6');
  });

  it('解析压缩块', () => {
    const parsed = parseCompactionResponse(
      JSON.stringify({ content: [{ type: 'text', text: 'x' }, { type: 'compaction', summary: '摘要', signature: 'sig' }] }),
    );
    expect(parsed).toEqual({ summary: '摘要', signature: 'sig' });
  });

  it('状态码分类', () => {
    expect(classifyCompactionFailure(400)).toBe('client-error');
    expect(classifyCompactionFailure(429)).toBe('rate-limited');
    expect(classifyCompactionFailure(503)).toBe('server-error');
  });

  it('成功返回摘要与签名', async () => {
    const fetchImpl: CompactionFetchImpl = async () => ({
      status: 200,
      text: async () => JSON.stringify({ content: [{ type: 'compaction', summary: '摘要', signature: 'sig' }] }),
    });
    const result = await executeAnthropicCompaction(
      { baseUrl: baseInput.baseUrl, apiKey: 'k', fetchImpl, sleep: async () => undefined },
      buildAnthropicCompactionRequest(baseInput),
    );
    expect(result.ok).toBe(true);
    expect(result.summary).toBe('摘要');
    expect(result.attempts).toBe(1);
  });

  it('4xx 不重试', async () => {
    let calls = 0;
    const fetchImpl: CompactionFetchImpl = async () => {
      calls += 1;
      return { status: 400, text: async () => 'bad' };
    };
    const result = await executeAnthropicCompaction(
      { baseUrl: baseInput.baseUrl, apiKey: 'k', fetchImpl, sleep: async () => undefined },
      buildAnthropicCompactionRequest(baseInput),
    );
    expect(result.ok).toBe(false);
    expect(result.failure).toBe('client-error');
    expect(calls).toBe(1);
  });

  it('5xx 退避后重试成功', async () => {
    let calls = 0;
    const fetchImpl: CompactionFetchImpl = async () => {
      calls += 1;
      if (calls === 1) {
        return { status: 503, text: async () => 'busy' };
      }
      return { status: 200, text: async () => JSON.stringify({ content: [{ type: 'compaction', summary: 'ok' }] }) };
    };
    const sleeps: number[] = [];
    const result = await executeAnthropicCompaction(
      {
        baseUrl: baseInput.baseUrl,
        apiKey: 'k',
        maxAttempts: 2,
        fetchImpl,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
      buildAnthropicCompactionRequest(baseInput),
    );
    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(2);
    expect(sleeps).toHaveLength(1);
  });

  it('响应无压缩块判无效', async () => {
    const fetchImpl: CompactionFetchImpl = async () => ({
      status: 200,
      text: async () => JSON.stringify({ content: [{ type: 'text', text: 'no compaction' }] }),
    });
    const result = await executeAnthropicCompaction(
      { baseUrl: baseInput.baseUrl, apiKey: 'k', maxAttempts: 1, fetchImpl, sleep: async () => undefined },
      buildAnthropicCompactionRequest(baseInput),
    );
    expect(result.ok).toBe(false);
    expect(result.failure).toBe('invalid-response');
  });
});

describe('压缩前缀切分与签名回放', () => {
  it('思考块与历史分离且历史顺序不变', () => {
    const split = splitCompactionPrefix({
      system: 'sys',
      tools: [{ name: 'read_file' }],
      messages: [
        { role: 'user', content: 'q' },
        { role: 'assistant', content: [{ type: 'thinking', thinking: '想' }, { type: 'text', text: '答' }] },
      ],
    });
    expect(split.system).toBe('sys');
    expect(split.tools).toHaveLength(1);
    expect(split.thinking).toHaveLength(1);
    expect(split.history).toHaveLength(2);
  });

  it('签名缺失判失败', () => {
    const result = replaySignedBlocks([{ text: 'a', signature: 's' }, { text: 'b' }]);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('missing-signature');
  });

  it('签名齐备时原样回放且字节一致', () => {
    const original = '  \n签名内容\t ';
    const result = replaySignedBlocks([{ text: original, signature: 's' }]);
    expect(result.ok).toBe(true);
    expect(isByteIdentical(original, result.blocks[0].text ?? '')).toBe(true);
  });

  it('字节比较能识别归一化差异', () => {
    expect(isByteIdentical('a b', 'a  b')).toBe(false);
    expect(isByteIdentical('a\tb', 'a b')).toBe(false);
  });
});
