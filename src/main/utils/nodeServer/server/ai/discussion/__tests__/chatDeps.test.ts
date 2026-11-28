// info generateOnce 契约测试：mock ai 包 generateText 与 aiRuntime 依赖链，锁定 maxOutputTokens 透传
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  generateText: jest.fn(async () => ({ text: '{}' })),
}));
jest.mock('../../../../../aiRuntime/ide/chat/ideChatService', () => ({
  resolveIdeModelRuntimeConfig: () => ({ ok: true, config: { modelId: 'test-model', vendor: 'custom', baseUrl: 'https://127.0.0.1/v1', apiKey: 'k' } }),
}));
jest.mock('../../../../../aiRuntime/core/modelFactory', () => ({
  createLanguageModel: jest.fn(() => 'test-language-model'),
}));
jest.mock('../../../../../ai/tools/_shared/schemaResolver', () => ({
  resolveToolInputSchema: () => ({ type: 'object', properties: {} }),
}));
jest.mock('../../../../../ai/tools/openclaw/web/webSearchTool', () => ({ webSearchTool: { description: 'search', parameters: {}, execute: async () => [] } }));
jest.mock('../../../../../ai/tools/openclaw/webFetch/tool', () => ({ webFetchTool: { description: 'fetch', parameters: {}, execute: async () => '' } }));

// info mapTurnStream 契约测试：锁定与真实 ai 包 fullStream 块形状的映射（text-delta.text / tool-call.toolName / 未知块丢弃）
import { mapTurnStream } from '../turnStream';
import { generateText } from 'ai';
import { defaultDiscussionTurnDeps } from '../chatDeps';

/** 构造 async 可迭代辅助 */
async function* toIter<T>(items: T[]): AsyncIterable<T> {
  for (const item of items) {
    yield item;
  }
}

describe('mapTurnStream（ai v6 fullStream 块映射契约）', () => {
  it('text-delta 块：从 text 字段取正文（实机 v6.0.219 形状）', async () => {
    const chunks = await collect(
      mapTurnStream(toIter([
        { type: 'text-start', id: 'text-0' },
        { type: 'text-delta', id: 'text-0', text: '第一段' },
        { type: 'text-delta', id: 'text-0', text: '第二段' },
        { type: 'text-end', id: 'text-0' },
      ])),
    );
    expect(chunks).toEqual([
      { type: 'text-delta', textDelta: '第一段' },
      { type: 'text-delta', textDelta: '第二段' },
    ]);
  });

  it('tool-call 块：透传工具名；其余块（error/finish/reasoning 等）丢弃', async () => {
    const chunks = await collect(
      mapTurnStream(toIter([
        { type: 'start' },
        { type: 'start-step' },
        { type: 'reasoning-delta', delta: '思考中' },
        { type: 'tool-call', toolCallId: 't1', toolName: 'webSearch', input: {} },
        { type: 'tool-result', toolCallId: 't1', output: [] },
        { type: 'error', message: 'boom' },
        { type: 'finish-step', reason: 'tool-calls' },
        { type: 'finish', reason: 'stop' },
      ])),
    );
    expect(chunks).toEqual([{ type: 'tool-call', toolName: 'webSearch' }]);
  });

  it('text 非字符串的 text-delta 块：安全丢弃不抛错', async () => {
    const chunks = await collect(
      mapTurnStream(toIter([
        { type: 'text-delta', id: 'text-1', text: 123 },
        { type: 'text-delta', id: 'text-1' },
      ])),
    );
    expect(chunks).toEqual([]);
  });
});

/** 消费整个流并收集为数组 */
async function collect(iter: AsyncIterable<{ type: 'text-delta'; textDelta: string } | { type: 'tool-call'; toolName: string }>) {
  const out: Array<{ type: 'text-delta'; textDelta: string } | { type: 'tool-call'; toolName: string }> = [];
  for await (const chunk of iter) {
    out.push(chunk);
  }
  return out;
}

describe('defaultDiscussionTurnDeps.generateOnce（maxOutputTokens 透传契约）', () => {
  it('调用方传入 maxOutputTokens：透传给 generateText，不硬编码 512', async () => {
    await defaultDiscussionTurnDeps.generateOnce({
      system: '系统提示',
      prompt: '问题',
      maxOutputTokens: 2048,
    });
    expect(generateText).toHaveBeenCalledWith(
      expect.objectContaining({ maxOutputTokens: 2048 }),
    );
  });

  it('未传入 maxOutputTokens：默认 2048（思考模型思考 token 计入输出预算，512 会被挤空）', async () => {
    await defaultDiscussionTurnDeps.generateOnce({ system: 's', prompt: 'q' });
    expect(generateText).toHaveBeenCalledWith(
      expect.objectContaining({ maxOutputTokens: 2048 }),
    );
  });
});
