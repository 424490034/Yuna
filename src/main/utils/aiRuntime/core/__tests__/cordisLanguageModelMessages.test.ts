/**
 * @jest-environment node
 */
/**
 * cordisLanguageModel 消息面对等测试
 *
 * 锁定 ai-sdk prompt → 官方 RequestMessage 契约的完整形状：
 * 系统提示位置、用户图片/文件附件、助手 file part 投影、
 * 工具结果多模态内容、消息身份与来源结构。
 */
import type { LanguageModelV3CallOptions, LanguageModelV3StreamPart } from '@ai-sdk/provider';

import {
  bindDshRootContext,
} from '../../ide/plugins/cordis/services/dshSessionCompat';
import {
  resetCordisLlmStreamSource,
  setCordisLlmStreamSource,
  type CordisLlmRequestMessage,
  type CordisLlmStreamChunk,
  type CordisLlmStreamOptions,
} from '../cordisLlmBridgeTypes';
import { createCordisLanguageModel } from '../cordisLanguageModel';

/** 已捕获的最近一次官方请求参数 */
let captured: CordisLlmStreamOptions | undefined;

/** 注入捕获型插件流源 */
function installSource(): void {
  setCordisLlmStreamSource({
    llm: {
      stream: (options: CordisLlmStreamOptions) => {
        captured = options;
        return (async function* (): AsyncGenerator<CordisLlmStreamChunk> {
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  });
}

/** 读尽桥接流片段 */
async function readStreamParts(
  model: ReturnType<typeof createCordisLanguageModel>,
  options: LanguageModelV3CallOptions,
): Promise<LanguageModelV3StreamPart[]> {
  const result = await model.doStream(options);
  const parts: LanguageModelV3StreamPart[] = [];
  const reader = result.stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    parts.push(value);
  }
  return parts;
}

/** 附件保存桩（记录调用并返回固定引用） */
function createAttachmentStubs(): {
  /** 已保存的图片请求记录 */
  savedImages: Array<{ mediaType: string; name?: string; bytes: number }>;
  /** 已保存的文件请求记录 */
  savedFiles: Array<{ name?: string; bytes: number }>;
} {
  const state: { savedImages: Array<{ mediaType: string; name?: string; bytes: number }>; savedFiles: Array<{ name?: string; bytes: number }> } = {
    savedImages: [],
    savedFiles: [],
  };
  bindDshRootContext({
    get: (name: string) => {
      if (name === 'attachments') {
        return {
          saveImage: async (input: { data: Uint8Array; mediaType: string; name?: string }) => {
            state.savedImages.push({ mediaType: input.mediaType, ...(input.name !== undefined ? { name: input.name } : {}), bytes: input.data.byteLength });
            return {
              attachmentId: `img-${state.savedImages.length}`,
              mediaType: input.mediaType,
              bytes: input.data.byteLength,
              width: 4,
              height: 2,
              ...(input.name !== undefined ? { name: input.name } : {}),
            };
          },
          saveFile: async (input: { data: Uint8Array; name?: string }) => {
            state.savedFiles.push({ ...(input.name !== undefined ? { name: input.name } : {}), bytes: input.data.byteLength });
            return {
              attachmentId: `file-${state.savedFiles.length}`,
              name: input.name ?? 'unnamed',
              bytes: input.data.byteLength,
            };
          },
        };
      }
      return undefined;
    },
  });
  return state;
}

afterEach(() => {
  resetCordisLlmStreamSource();
  bindDshRootContext(undefined);
  captured = undefined;
});

describe('系统提示位置', () => {
  it('首个 system 合并顶层 system 字段且后续 system 原位保留', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: [
        { role: 'system', content: 'A' },
        { role: 'user', content: [{ type: 'text', text: 'u1' }] },
        { role: 'system', content: 'B' },
        { role: 'user', content: [{ type: 'text', text: 'u2' }] },
      ],
    });
    expect(captured?.system).toBe('A');
    expect(captured?.messages.map((message) => message.role)).toEqual([
      'user',
      'system',
      'user',
    ]);
    const mid = captured?.messages[1];
    expect(mid && mid.role === 'system' ? mid.content : undefined).toEqual([
      { type: 'text', text: 'B' },
    ]);
    expect(mid && mid.role === 'system' ? mid.source : undefined).toEqual({
      kind: 'system-prompt',
    });
  });
});

describe('用户消息转换', () => {
  it('文本与空文本过滤', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: [
        {
          role: 'user',
          content: [
            { type: 'text', text: '' },
            { type: 'text', text: '正文' },
          ],
        },
      ],
    });
    expect(captured?.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: '正文' }] },
    ]);
  });

  it('data URL 图片经附件服务保存为官方 image 块', async () => {
    const stubs = createAttachmentStubs();
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: [
        {
          role: 'user',
          content: [
            { type: 'text', text: '看图' },
            {
              type: 'file',
              mediaType: 'image/png',
              data: 'aGVsbG8=',
            },
          ],
        },
      ],
    });
    expect(stubs.savedImages.map((item) => item.mediaType)).toEqual(['image/png']);
    expect(captured?.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: '看图' },
          {
            type: 'image',
            attachment: {
              attachmentId: 'img-1',
              mediaType: 'image/png',
              bytes: 5,
              width: 4,
              height: 2,
            },
          },
        ],
      },
    ]);
  });

  it('非图片文件经附件服务保存为官方 file 块', async () => {
    const stubs = createAttachmentStubs();
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: [
        {
          role: 'user',
          content: [
            { type: 'file', mediaType: 'text/plain', data: 'aGk=', filename: 'note.txt' },
          ],
        },
      ],
    });
    expect(stubs.savedFiles.map((item) => item.name)).toEqual(['note.txt']);
    expect(captured?.messages[0] && captured.messages[0].role === 'user'
      ? captured.messages[0].content
      : undefined).toEqual([
      {
        type: 'file',
        attachment: { attachmentId: 'file-1', name: 'note.txt', bytes: 2 },
      },
    ]);
  });
});

describe('助手消息转换', () => {
  it('text/reasoning/tool-call 全形状映射并带模型来源', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: [
        {
          role: 'assistant',
          content: [
            { type: 'text', text: '答' },
            { type: 'reasoning', text: '想' },
            { type: 'tool-call', toolCallId: 'call-1', toolName: 'read', input: '{"p":1}' },
          ],
        },
        { role: 'user', content: [{ type: 'text', text: 'next' }] },
      ],
    });
    expect(captured?.messages[0]).toEqual({
      id: 'host-assistant-0',
      role: 'assistant',
      content: [
        { type: 'text', text: '答' },
        { type: 'reasoning', text: '想' },
        { type: 'tool-call', id: 'call-1', name: 'read', arguments: '{"p":1}' },
      ],
      source: { kind: 'model', provider: 'acme', model: 'm1' },
    });
  });

  it('助手 file part 投影为占位文本块（官方 file 原生不外发）', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: [
        {
          role: 'assistant',
          content: [
            { type: 'text', text: '附件：' },
            { type: 'file', mediaType: 'application/pdf', data: 'ZGF0YQ==', filename: 'r.pdf' },
          ],
        },
        { role: 'user', content: [{ type: 'text', text: 'next' }] },
      ],
    });
    const first = captured?.messages[0];
    expect(first && first.role === 'assistant' ? first.content : undefined).toEqual([
      { type: 'text', text: '附件：' },
      { type: 'text', text: '[文件附件 r.pdf]' },
    ]);
  });

  it('助手 tool-result part 折算文本回放', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-9',
              toolName: 'read',
              output: { type: 'text', value: '回放' },
            },
          ],
        },
        { role: 'user', content: [{ type: 'text', text: 'next' }] },
      ],
    });
    expect(captured?.messages.map((message) => message.role)).toEqual(['assistant', 'user']);
    const first = captured?.messages[0];
    expect(first && first.role === 'assistant' ? first.content : undefined).toEqual([
      { type: 'text', text: '回放' },
    ]);
  });
});

describe('工具结果转换', () => {
  it('text/json/execution-denied 与 isError 标记', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: [
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call-1', toolName: 't', input: '{}' }] },
        {
          role: 'tool',
          content: [
            { type: 'tool-result', toolCallId: 'call-1', toolName: 't', output: { type: 'text', value: '结果' } },
            { type: 'tool-result', toolCallId: 'call-2', toolName: 't', output: { type: 'json', value: { ok: true } } },
            {
              type: 'tool-result',
              toolCallId: 'call-3',
              toolName: 't',
              output: { type: 'execution-denied', reason: '用户拒绝' },
            },
            { type: 'tool-result', toolCallId: 'call-4', toolName: 't', output: { type: 'error-text', value: '炸了' } },
          ],
        },
        { role: 'user', content: [{ type: 'text', text: 'next' }] },
      ],
    });
    expect(captured?.messages[1]?.role).toBe('tool');
    const messages: CordisLlmRequestMessage[] = captured?.messages ?? [];
    const toolMessages = messages.filter(
      (message) => message.role === 'tool' && 'toolCallId' in message,
    );
    expect(toolMessages.map((message) => message.toolCallId)).toEqual(
      ['call-1', 'call-2', 'call-3', 'call-4'],
    );
    expect(toolMessages.map((message) => message.isError === true)).toEqual([
      false,
      false,
      true,
      true,
    ]);
  });

  it('content 数组输出展开为文本与 image/file 块', async () => {
    const stubs = createAttachmentStubs();
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: [
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call-1', toolName: 'shot', input: '{}' }] },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'shot',
              output: {
                type: 'content',
                value: [
                  { type: 'text', text: '截图' },
                  { type: 'file-data', data: 'aW1n', mediaType: 'image/png' },
                  { type: 'file-data', data: 'ZmlsZQ==', mediaType: 'text/plain', filename: 'f.txt' },
                ],
              },
            },
          ],
        },
        { role: 'user', content: [{ type: 'text', text: 'next' }] },
      ],
    });
    expect(stubs.savedImages.length).toBe(1);
    expect(stubs.savedFiles.map((item) => item.name)).toEqual(['f.txt']);
    const messages: CordisLlmRequestMessage[] = captured?.messages ?? [];
    const toolMessage = messages.find(
      (message) => message.role === 'tool' && 'toolCallId' in message && message.toolCallId === 'call-1',
    );
    expect(
      toolMessage && 'content' in toolMessage
        ? toolMessage.content.map((block) => block.type)
        : [],
    ).toEqual(['text', 'image', 'file']);
  });

  it('空结果回退占位文本', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: [
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call-1', toolName: 't', input: '{}' }] },
        {
          role: 'tool',
          content: [
            { type: 'tool-result', toolCallId: 'call-1', toolName: 't', output: { type: 'text', value: '' } },
          ],
        },
        { role: 'user', content: [{ type: 'text', text: 'next' }] },
      ],
    });
    const messages: CordisLlmRequestMessage[] = captured?.messages ?? [];
    const toolMessage = messages.find((message) => message.role === 'tool');
    expect(
      toolMessage && 'content' in toolMessage ? toolMessage.content : undefined,
    ).toEqual([{ type: 'text', text: '(no output)' }]);
  });

  it('内容输出无可用附件服务时降级为文本说明', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: [
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call-1', toolName: 'shot', input: '{}' }] },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'shot',
              output: {
                type: 'content',
                value: [{ type: 'file-data', data: 'aW1n', mediaType: 'image/png' }],
              },
            },
          ],
        },
        { role: 'user', content: [{ type: 'text', text: 'next' }] },
      ],
    });
    const messages: CordisLlmRequestMessage[] = captured?.messages ?? [];
    const toolMessage = messages.find((message) => message.role === 'tool');
    expect(
      toolMessage && 'content' in toolMessage ? toolMessage.content : undefined,
    ).toEqual([{ type: 'text', text: '[图片内容不可用]' }]);
  });
});
