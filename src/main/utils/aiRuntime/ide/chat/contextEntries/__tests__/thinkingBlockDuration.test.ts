/**
 * @jest-environment node
 */
// info 思考块级时长持久化测试：
// info 验证读盘保留 durationMs，以及从模型消息 providerOptions/providerMetadata 投影时长
import type { ModelMessage } from 'ai';
import {
  blocksFromModelMessage,
  parseMessageBlocks,
} from '../messageBlocks';

describe('parseMessageBlocks（思考块时长）', () => {
  // info 合法 durationMs 读盘保留
  it('合法 durationMs 读盘保留', () => {
    const blocks = parseMessageBlocks([
      { type: 'thinking', text: '思考', durationMs: 1200 },
    ]);
    expect(blocks).toEqual([{ type: 'thinking', text: '思考', durationMs: 1200 }]);
  });

  // info 非法 durationMs 丢弃且不影响其余字段
  it('非法 durationMs 丢弃', () => {
    const blocks = parseMessageBlocks([
      { type: 'thinking', text: '思考', durationMs: -1, signature: 'sig' },
    ]);
    expect(blocks).toEqual([{ type: 'thinking', text: '思考', signature: 'sig' }]);
  });
});

describe('blocksFromModelMessage（思考块时长）', () => {
  // info 从 providerOptions.yuna.durationMs 投影时长
  it('从 providerOptions 投影时长', () => {
    const message = {
      role: 'assistant',
      content: [
        {
          type: 'reasoning',
          text: '思考',
          providerOptions: { yuna: { durationMs: 800 } },
        },
      ],
    } as unknown as ModelMessage;
    const { blocks } = blocksFromModelMessage(message);
    expect(blocks).toEqual([{ type: 'thinking', text: '思考', durationMs: 800 }]);
  });

  // info 从 providerMetadata.yuna.durationMs 投影时长
  it('从 providerMetadata 投影时长', () => {
    const message = {
      role: 'assistant',
      content: [
        {
          type: 'reasoning',
          text: '思考',
          providerMetadata: { yuna: { durationMs: 600 } },
        },
      ],
    } as unknown as ModelMessage;
    const { blocks } = blocksFromModelMessage(message);
    expect(blocks).toEqual([{ type: 'thinking', text: '思考', durationMs: 600 }]);
  });
});
