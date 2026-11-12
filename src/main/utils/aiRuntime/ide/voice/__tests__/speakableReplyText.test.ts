import {
  extractSpeakableAssistantText,
} from '../speakableReplyText';

describe('extractSpeakableAssistantText', () => {
  it('非结构化纯文本原样返回（仅剥离思考标签）', () => {
    expect(extractSpeakableAssistantText('<think>内部</think>最终答案')).toBe('最终答案');
  });

  it('内嵌 XML 协议消息：末尾工具块之后的收尾文本朗读，协议标签不读出', () => {
    const raw = [
      '先分析一下代码。',
      '<tool_call tool="read_file">{"path":"a.ts"}</tool_call>',
      '<tool_result tool="read_file" success="true">文件内容</tool_result>',
      '收尾总结。',
    ].join('\n');
    expect(extractSpeakableAssistantText(raw)).toBe('收尾总结。');
  });

  it('内嵌 XML 协议消息无收尾文本时返回空串', () => {
    const raw = '<tool_call tool="read_file">{"path":"a.ts"}</tool_call>\n<tool_result tool="read_file" success="true">文件内容</tool_result>';
    expect(extractSpeakableAssistantText(raw)).toBe('');
  });

  it('结构化消息：begin_outcome 后文本朗读，之前过程叙述跳过', () => {
    const raw = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'text', text: '过程分析。' },
        { type: 'tool', toolUseId: 't1', name: 'begin_outcome', args: {}, result: 'ok', success: true },
        { type: 'text', text: '正式正文。' },
      ],
    });
    expect(extractSpeakableAssistantText(raw)).toBe('正式正文。');
  });

  it('无 outcome 标记时取末尾工具块后的收尾文本', () => {
    const raw = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'text', text: '开头叙述。' },
        { type: 'tool', toolUseId: 't1', name: 'read_file', args: {}, result: 'ok', success: true },
        { type: 'text', text: '收尾总结。' },
      ],
    });
    expect(extractSpeakableAssistantText(raw)).toBe('收尾总结。');
  });

  it('纯文字回复全文返回', () => {
    const raw = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'text', text: '直接回答。' }],
    });
    expect(extractSpeakableAssistantText(raw)).toBe('直接回答。');
  });

  it('纯工具轮无收尾文本返回空串', () => {
    const raw = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'tool', toolUseId: 't1', name: 'read_file', args: {}, result: 'ok', success: true },
      ],
    });
    expect(extractSpeakableAssistantText(raw)).toBe('');
  });

  it('脏包络按修复性解析提取收尾文本', () => {
    const good = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'tool', toolUseId: 't1', name: 'read_file', args: {}, result: 'ok', success: true },
        { type: 'text', text: '修复后的收尾。' },
      ],
    });
    expect(extractSpeakableAssistantText(`${good}尾随垃圾`)).toBe('修复后的收尾。');
  });

  it('已有正式 outcome 文本时尾部垃圾不参与拼接', () => {
    const good = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'tool', toolUseId: 't1', name: 'begin_outcome', args: {}, result: 'ok', success: true },
        { type: 'text', text: '正式正文。' },
      ],
    });
    expect(extractSpeakableAssistantText(`${good}尾随垃圾`)).toBe('正式正文。');
  });

  it('思考块 reasoning 不参与朗读', () => {
    const raw = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'text', text: '可见回复。' }],
      reasoning: [{ text: '隐藏推理' }],
    });
    expect(extractSpeakableAssistantText(raw)).toBe('可见回复。');
  });
});
