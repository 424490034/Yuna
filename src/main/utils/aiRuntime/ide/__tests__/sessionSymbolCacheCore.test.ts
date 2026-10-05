import { extractSearchSnippet, searchSessionHistory } from '../chat/sessionSearchCore';
import { stringifyAgentAssistantPayload } from '../chat/structuredAssistantCore';
import {
  createSymbolIndexStore,
  extractSymbolsFromContent,
  matchSymbolHits,
} from '../chat/symbolIndexCore';
import { applyAnthropicCacheBreakpoints } from '../chat/anthropicCacheCore';

describe('sessionSearchCore 会话历史搜索', () => {
  const threads = [
    { id: 't1', title: '登录页修复', updatedAt: 200 },
    { id: 't2', title: '接口联调', updatedAt: 100 },
  ];
  const messages = {
    t1: [
      { id: 'm1', role: 'user', content: '帮我检查登录页的 token 校验' },
      { id: 'm2', role: 'assistant', content: '好的，我来看下登录页逻辑\n重点检查 token 过期分支' },
    ],
    t2: [{ id: 'm3', role: 'user', content: 'TOKEN 环境变量怎么配置' }],
  };

  it('大小写不敏感命中并提取行级 snippet', () => {
    const hits = searchSessionHistory(threads, messages, 'token', 20);
    expect(hits.length).toBe(3);
    expect(hits[0].threadId).toBe('t1');
    expect(hits[0].snippet).toContain('token');
  });

  it('按线程 updatedAt 倒序（最新线程优先）', () => {
    const hits = searchSessionHistory(threads, messages, 'token', 20);
    expect(hits[0].at).toBe(200);
    expect(hits[hits.length - 1].at).toBe(100);
  });

  it('空关键词与超限 limit 返回空', () => {
    expect(searchSessionHistory(threads, messages, '  ', 20)).toEqual([]);
    expect(searchSessionHistory(threads, messages, 'token', 2).length).toBe(2);
  });

  it('结构化 assistant 消息展开后再搜索：JSON 字段名不误命中、正文可命中', () => {
    // JSON 噪声消息：原文含 "_asyncAssistant" 字段名，正文是可读结论
    const structured = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'text', text: '构建流程结论：先 build 再打包' }],
    });
    const messages2 = {
      t1: [
        { id: 'm1', role: 'assistant', content: structured },
        { id: 'm2', role: 'assistant', content: structured },
      ],
    };
    // 展开：正文关键词可命中，snippet 展示可读文本而非 JSON
    const hits = searchSessionHistory([threads[0]!], messages2, '构建流程', 20);
    expect(hits.length).toBe(2);
    expect(hits[0]!.snippet).toContain('构建流程结论');
    expect(hits[0]!.snippet).not.toContain('_asyncAssistant');
    // JSON 字段名不再是搜索命中源
    expect(searchSessionHistory([threads[0]!], messages2, 'asyncassistant', 20)).toEqual([]);
  });

  it('snippet 超长截断并保留命中上下文', () => {
    const long = `${'x'.repeat(300)}token${'y'.repeat(300)}`;
    const snippet = extractSearchSnippet(long, 'token');
    expect(snippet).not.toBeNull();
    expect(snippet!.length).toBeLessThanOrEqual(163);
    expect(snippet).toContain('token');
    expect(snippet!.startsWith('…')).toBe(true);
  });
});

describe('symbolIndexCore 符号索引', () => {
  const content = [
    'export function doWork() {}',
    'export class Worker {',
    'export interface WorkerOpts { name: string }',
    'export type WorkerKind = "a" | "b";',
    'export const WORKER_LIMIT = 3;',
  ].join('\n');

  it('从内容提取跨语言符号（function/class/interface/type/const）', () => {
    const symbols = extractSymbolsFromContent('src/worker.ts', content);
    const names = symbols.map((s) => s.name);
    expect(names).toContain('doWork');
    expect(names).toContain('Worker');
    expect(names).toContain('WorkerOpts');
    expect(names).toContain('WorkerKind');
    expect(names).toContain('WORKER_LIMIT');
    expect(symbols.every((s) => s.path === 'src/worker.ts')).toBe(true);
  });

  it('索引存储按 root 隔离且支持条目覆盖', () => {
    const store = createSymbolIndexStore();
    store.set('/rootA', 'a.ts', { mtimeMs: 1, symbols: [{ name: 'A', path: 'a.ts', line: 1, kind: 'function' }] });
    store.set('/rootB', 'b.ts', { mtimeMs: 2, symbols: [{ name: 'B', path: 'b.ts', line: 1, kind: 'function' }] });
    expect(store.get('/rootA')?.size).toBe(1);
    store.set('/rootA', 'a.ts', { mtimeMs: 9, symbols: [] });
    expect(store.get('/rootA')?.get('a.ts')?.mtimeMs).toBe(9);
    store.clear('/rootA');
    expect(store.get('/rootA')).toBeUndefined();
    expect(store.get('/rootB')?.size).toBe(1);
  });

  it('命中匹配前缀优先并限量', () => {
    const pool = [
      { name: 'loadData', path: 'a.ts', line: 1, kind: 'function' },
      { name: 'DataLoader', path: 'b.ts', line: 2, kind: 'class' },
      { name: 'dataFetch', path: 'c.ts', line: 3, kind: 'function' },
    ];
    const hits = matchSymbolHits(pool, 'data', 2);
    expect(hits.length).toBe(2);
    // info 前缀命中（dataFetch）排在子串命中（loadData/DataLoader）之前
    expect(hits[0].name).toBe('dataFetch');
    // info 剩余按名称字典序：DataLoader < loadData
    expect(hits[1].name).toBe('DataLoader');
    expect(matchSymbolHits(pool, '', 5)).toEqual([]);
  });
});

describe('anthropicCacheCore prompt cache 断点', () => {
  /** 断言用消息形状（providerOptions 可选） */
  type TestMsg = { role: string; content: string; providerOptions?: Record<string, unknown> };

  it('stable-prefix：断点挂易变尾部之前的第二条非 assistant 消息（跨轮命中历史缓存）', () => {
    const messages: TestMsg[] = [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' },
      { role: 'user', content: '继续' },
    ];
    const marked = applyAnthropicCacheBreakpoints(messages);
    // info 第二条非 assistant（index 0）挂断点：前缀与上一轮写入的缓存条目重合
    expect(marked[0].providerOptions).toEqual({
      anthropic: { cacheControl: { type: 'ephemeral' } },
    });
    // info assistant 消息不承载断点（Anthropic 侧会忽略）
    expect(marked[1].providerOptions).toBeUndefined();
    // info 尾部（本轮新 user）作为尾部候选同样挂断点，供本轮请求写入缓存条目
    expect(marked[2].providerOptions).toEqual({
      anthropic: { cacheControl: { type: 'ephemeral' } },
    });
    // info 原数组不被修改（浅拷贝语义）
    expect(messages[0].providerOptions).toBeUndefined();
  });

  it('尾部为 assistant 且仅一条非 assistant（首轮）时挂该消息本身', () => {
    const messages: TestMsg[] = [
      { role: 'user', content: 'q' },
      { role: 'assistant', content: 'a' },
    ];
    const marked = applyAnthropicCacheBreakpoints(messages);
    expect(marked[0].providerOptions).toBeDefined();
    expect(marked[1].providerOptions).toBeUndefined();
  });

  it('空消息与既有 providerOptions 合并安全', () => {
    expect(applyAnthropicCacheBreakpoints([])).toEqual([]);
    const existing: TestMsg[] = [
      { role: 'user', content: 'q', providerOptions: { anthropic: { ttl: 'keep' } } },
    ];
    const marked = applyAnthropicCacheBreakpoints(existing);
    expect((marked[0].providerOptions?.anthropic as Record<string, unknown>).cacheControl).toEqual({
      type: 'ephemeral',
    });
    expect((marked[0].providerOptions?.anthropic as Record<string, unknown>).ttl).toBe('keep');
  });
});
