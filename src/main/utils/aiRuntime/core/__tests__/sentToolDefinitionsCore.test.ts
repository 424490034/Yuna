/**
 * @jest-environment node
 */
// info sentToolDefinitionsCore 单元测试：工具定义记账 + 不活跃工具回取
import { SentToolDefinitions, findDeclaredToolNames } from '../sentToolDefinitionsCore';

interface Tool {
  name: string;
  description: string;
}

describe('SentToolDefinitions', () => {
  it('record 后按名取回历史定义', () => {
    const sent = new SentToolDefinitions<Tool>();
    const read = { name: 'read', description: 'read file' };
    sent.record([read, { name: 'write', description: 'write file' }]);
    expect(sent.inactiveFor(['read', 'write', 'grep'], [read])).toEqual([{ name: 'write', description: 'write file' }]);
  });

  it('从未发送过同名工具的定义被跳过', () => {
    const sent = new SentToolDefinitions<Tool>();
    sent.record([{ name: 'read', description: 'read file' }]);
    // info grep 从未发送过 → 跳过；无命中返回 undefined
    expect(sent.inactiveFor(['grep'], [])).toBeUndefined();
  });

  it('无声明列表返回 undefined', () => {
    const sent = new SentToolDefinitions<Tool>();
    sent.record([{ name: 'read', description: 'x' }]);
    expect(sent.inactiveFor(undefined, [])).toBeUndefined();
  });

  it('全部活跃时返回 undefined', () => {
    const sent = new SentToolDefinitions<Tool>();
    const read = { name: 'read', description: 'x' };
    sent.record([read]);
    expect(sent.inactiveFor(['read'], [read])).toBeUndefined();
  });
});

describe('findDeclaredToolNames', () => {
  it('倒序取最近一次助手消息声明的工具名', () => {
    const messages = [
      { role: 'assistant', requestControls: { tools: { declared: ['old'] } } },
      { role: 'user' },
      { role: 'assistant', requestControls: { tools: { declared: ['read', 'write'] } } },
    ];
    expect(findDeclaredToolNames(messages)).toEqual(['read', 'write']);
  });

  it('无声明返回 undefined', () => {
    expect(findDeclaredToolNames([{ role: 'user' }])).toBeUndefined();
  });
});
