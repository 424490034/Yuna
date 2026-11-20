/**
 * handoffPipelineCore 测试 — 侧请求构建 / 工具选择兼容重试 / 产物提交为压缩条目
 */
import {
  buildHandoffCompactionEntry,
  buildHandoffSideRequest,
  extractHandoffText,
  hasHandoffContent,
  resolveHandoffToolChoice,
} from '../handoffPipelineCore';

describe('buildHandoffSideRequest', () => {
  it('指令置尾部 user 消息并沿用主链路缓存键与系统提示', () => {
    const req = buildHandoffSideRequest({
      systemPrompt: 'SYS',
      tools: [{ name: 'read_file' }],
      messages: [{ role: 'user', content: 'hi' }],
      instruction: '写交接文档',
      promptCacheKey: 'cache-abc',
    });
    expect(req.systemPrompt).toBe('SYS');
    expect(req.tools).toEqual([{ name: 'read_file' }]);
    expect(req.messages).toHaveLength(2);
    expect(req.messages[1]).toEqual({ role: 'user', content: '写交接文档' });
    expect(req.promptCacheKey).toBe('cache-abc');
    expect(req.toolChoice).toBe('none');
  });

  it('不修改入参历史（拷贝后追加）', () => {
    const messages = [{ role: 'user', content: 'hi' }];
    buildHandoffSideRequest({
      systemPrompt: 'S',
      tools: [],
      messages,
      instruction: 'x',
      promptCacheKey: 'k',
    });
    expect(messages).toHaveLength(1);
  });
});

describe('resolveHandoffToolChoice', () => {
  it('provider 拒绝显式 none 时改用 auto', () => {
    expect(resolveHandoffToolChoice(true)).toBe('auto');
    expect(resolveHandoffToolChoice(false)).toBe('none');
  });
});

describe('extractHandoffText', () => {
  it('仅拼接文本块，忽略工具调用块', () => {
    expect(
      extractHandoffText([
        { type: 'text', text: '第一段' },
        { type: 'tool-call' },
        { type: 'text', text: '第二段' },
      ]),
    ).toBe('第一段\n第二段');
  });

  it('无文本块返回空串', () => {
    expect(extractHandoffText([{ type: 'tool-call' }])).toBe('');
    expect(extractHandoffText([{ type: 'text' }])).toBe('');
  });
});

describe('buildHandoffCompactionEntry', () => {
  it('method 为 handoff、fromExtension 为 false、含边界与 token 投影', () => {
    const entry = buildHandoffCompactionEntry({
      document: '交接文档',
      firstKeptEntryId: 'e-4',
      tokensBefore: 120000,
      tokensAfter: 20000,
    });
    expect(entry).toMatchObject({
      type: 'compaction',
      method: 'handoff',
      summary: '交接文档',
      firstKeptEntryId: 'e-4',
      tokensBefore: 120000,
      tokensAfter: 20000,
      fromExtension: false,
    });
    expect(entry.details).toBeUndefined();
  });

  it('有文件操作时合并为 details', () => {
    const entry = buildHandoffCompactionEntry({
      document: 'd',
      firstKeptEntryId: 'e-1',
      tokensBefore: 1,
      tokensAfter: 1,
      readFiles: ['a.ts'],
      modifiedFiles: ['b.ts'],
    });
    expect(entry.details).toEqual({ readFiles: ['a.ts'], modifiedFiles: ['b.ts'] });
  });

  it('产物不含任何会话身份字段（提交不改会话 id）', () => {
    const entry = buildHandoffCompactionEntry({
      document: 'd',
      firstKeptEntryId: 'e-1',
      tokensBefore: 1,
      tokensAfter: 1,
    });
    expect(Object.keys(entry)).not.toContain('sessionId');
  });

  it('finishReason=length 时拒绝构造压缩条目（截断文档不得提交）', () => {
    expect(() =>
      buildHandoffCompactionEntry({
        document: '## 目标\n半截交接文档',
        finishReason: 'length',
        firstKeptEntryId: 'e-1',
        tokensBefore: 100,
        tokensAfter: 10,
      }),
    ).toThrow('交接产物不可提交');
  });

  it('空白文档拒绝构造压缩条目', () => {
    expect(() =>
      buildHandoffCompactionEntry({
        document: '   \n ',
        firstKeptEntryId: 'e-1',
        tokensBefore: 100,
        tokensAfter: 10,
      }),
    ).toThrow('交接产物不可提交');
  });

  it('完整文档（finishReason=stop）正常构造', () => {
    const entry = buildHandoffCompactionEntry({
      document: '## 目标\n完整交接文档',
      finishReason: 'stop',
      firstKeptEntryId: 'e-1',
      tokensBefore: 100,
      tokensAfter: 10,
    });
    expect(entry.summary).toBe('## 目标\n完整交接文档');
  });
});

describe('hasHandoffContent', () => {
  it('空白产物判为无内容', () => {
    expect(hasHandoffContent('  \n ')).toBe(false);
    expect(hasHandoffContent('doc')).toBe(true);
  });
});
