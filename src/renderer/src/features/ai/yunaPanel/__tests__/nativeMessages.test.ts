// info 原生消息投影单测：尾部空白 assistant 裁剪、有效内容保留、非尾部空白不裁剪
import type { ChatMessage } from '../../../../../packages/ide/src/features/yuna/panelEntry';
import { projectNativeMessages } from '../nativeMessages';

// info 构造用户消息
function buildUser(content: string): ChatMessage {
  return { role: 'user', content };
}

// info 构造 assistant 消息
function buildAssistant(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return { role: 'assistant', content: '', ...overrides };
}

describe('projectNativeMessages', () => {
  it('裁剪尾部单条空白 assistant', () => {
    const messages = [buildUser('hi'), buildAssistant()];
    expect(projectNativeMessages(messages)).toEqual([messages[0]]);
  });

  it('裁剪尾部连续空白 assistant', () => {
    const messages = [buildUser('hi'), buildAssistant(), buildAssistant({ content: '   ' })];
    expect(projectNativeMessages(messages)).toEqual([messages[0]]);
  });

  it('保留带思考内容的尾部 assistant', () => {
    const messages = [buildUser('hi'), buildAssistant({ thinking: '分析中' })];
    expect(projectNativeMessages(messages)).toEqual(messages);
  });

  it('保留 failed 终态 assistant', () => {
    const messages = [buildUser('hi'), buildAssistant({ status: 'failed' })];
    expect(projectNativeMessages(messages)).toEqual(messages);
  });

  it('保留 aborted 终态 assistant', () => {
    const messages = [buildUser('hi'), buildAssistant({ status: 'aborted' })];
    expect(projectNativeMessages(messages)).toEqual(messages);
  });

  it('保留携带工具 part 的尾部 assistant（内容为空但非空白气泡）', () => {
    // info 运行时会话可能携带工具 part（ChatMessage.parts 类型仅声明用户片段），按真实形态注入
    const toolMessages = [
      buildUser('hi'),
      {
        role: 'assistant',
        content: '',
        parts: [{ kind: 'tool_call', toolName: 'Bash' }],
      } as unknown as ChatMessage,
    ];
    expect(projectNativeMessages(toolMessages)).toEqual(toolMessages);
  });

  it('保留携带 user parts 的尾部用户消息', () => {
    const messages = [
      buildAssistant({ content: '好的' }),
      {
        role: 'user',
        content: '',
        parts: [{ kind: 'file_ref', relPath: 'src/a.ts' }],
      } as ChatMessage,
    ];
    expect(projectNativeMessages(messages)).toEqual(messages);
  });

  it('非尾部空白 assistant 不裁剪', () => {
    const messages = [buildUser('hi'), buildAssistant(), buildAssistant({ content: '完成' })];
    expect(projectNativeMessages(messages)).toEqual(messages);
  });

  it('不修改入参数组', () => {
    const messages = [buildUser('hi'), buildAssistant()];
    projectNativeMessages(messages);
    expect(messages).toHaveLength(2);
  });
});
