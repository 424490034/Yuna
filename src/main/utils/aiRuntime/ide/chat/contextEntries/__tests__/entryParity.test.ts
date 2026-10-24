/**
 * 条目路径与旧路径等价测试（W1.3）
 *
 * 同一输入下两条路径产出同一请求快照；带工具历史时结构保持一致。
 */
import type { ModelMessage } from 'ai';
import {
  buildStepRequestMessages,
  initEntryLedger,
} from '../sendPathWiring';
import { appendPendingSteer } from '../stepLedger';

/** 纯文本对话 */
const TEXT_MESSAGES: ModelMessage[] = [
  { role: 'user', content: '你好' },
  { role: 'assistant', content: '在的' },
  { role: 'user', content: '继续' },
];

/** 含思考、工具调用与工具结果的对话 */
const TOOL_MESSAGES: ModelMessage[] = [
  { role: 'user', content: '查一下' },
  {
    role: 'assistant',
    content: [
      { type: 'reasoning', text: '先分析' },
      { type: 'text', text: '执行中' },
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'read', input: { path: 'a.ts' } },
    ],
  },
  {
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId: 'call-1',
        toolName: 'read',
        output: { type: 'text', value: 'ok' },
      },
    ],
  },
  { role: 'assistant', content: '完成了' },
];

describe('条目路径 ↔ 旧路径等价', () => {
  it('纯文本对话请求快照一致', () => {
    const entries = initEntryLedger(TEXT_MESSAGES, 1000);
    const legacy = buildStepRequestMessages({
      mode: 'legacy',
      entries,
      legacyMessages: TEXT_MESSAGES,
    });
    const entry = buildStepRequestMessages({
      mode: 'entry',
      entries,
      legacyMessages: TEXT_MESSAGES,
    });
    expect(entry).toEqual(legacy);
  });

  it('工具历史结构保持一致', () => {
    const entries = initEntryLedger(TOOL_MESSAGES, 1000);
    const legacy = buildStepRequestMessages({
      mode: 'legacy',
      entries,
      legacyMessages: TOOL_MESSAGES,
    });
    const entry = buildStepRequestMessages({
      mode: 'entry',
      entries,
      legacyMessages: TOOL_MESSAGES,
    });
    expect(entry).toEqual(legacy);
  });

  it('待注入尾注在两条路径同序追加', () => {
    const entries = appendPendingSteer(initEntryLedger(TEXT_MESSAGES, 1000), '注意安全', 2000);
    const legacy = buildStepRequestMessages({
      mode: 'legacy',
      entries,
      legacyMessages: TEXT_MESSAGES,
      trailingNotices: ['注意安全'],
    });
    const entry = buildStepRequestMessages({
      mode: 'entry',
      entries,
      legacyMessages: TEXT_MESSAGES,
      trailingNotices: ['注意安全'],
    });
    expect(entry).toEqual(legacy);
    expect(entry[entry.length - 1]).toEqual({ role: 'user', content: '注意安全' });
  });

  it('旧路径未命中账本时原样返回输入消息', () => {
    const entries = initEntryLedger(TEXT_MESSAGES, 1000);
    const legacy = buildStepRequestMessages({
      mode: 'legacy',
      entries,
      legacyMessages: TEXT_MESSAGES,
    });
    expect(legacy).toEqual(TEXT_MESSAGES);
  });
});
