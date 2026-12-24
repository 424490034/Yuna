import { buildAssistantSpeakText } from '../../../../../../agent-chat/src/utils/assistantSpeakText';

describe('buildAssistantSpeakText：朗读文本提取', () => {
  it('非 agent 纯文本消息全文保留（ask/debug 模式外显即全文）', () => {
    expect(buildAssistantSpeakText('你好，世界')).toBe('你好，世界');
  });

  it('剥离正文内嵌的思考标签内容', () => {
    expect(buildAssistantSpeakText('<think>内部推理</think>最终答案')).toBe('最终答案');
  });

  it('结构化消息：begin_outcome 之后的外显正文朗读，之前的过程叙述跳过', () => {
    const raw = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'text', text: '过程分析：我先看看代码。' },
        { type: 'tool', toolUseId: 't1', name: 'begin_outcome', args: {}, result: 'ok', success: true },
        { type: 'text', text: '修改完成，共两处。' },
      ],
    });
    expect(buildAssistantSpeakText(raw)).toBe('修改完成，共两处。');
  });

  it('结构化消息：无 outcome 标记时只取末尾工具块后的收尾文本', () => {
    const raw = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'text', text: '开头的叙述。' },
        { type: 'tool', toolUseId: 't1', name: 'read_file', args: {}, result: 'ok', success: true },
        { type: 'text', text: '收尾总结。' },
      ],
    });
    expect(buildAssistantSpeakText(raw)).toBe('收尾总结。');
  });

  it('纯文字回复（无工具块）全文朗读', () => {
    const raw = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'text', text: '直接回答：是的。' }],
    });
    expect(buildAssistantSpeakText(raw)).toBe('直接回答：是的。');
  });

  it('纯工具轮无收尾文本时返回空串（不朗读）', () => {
    const raw = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'tool', toolUseId: 't1', name: 'read_file', args: {}, result: 'ok', success: true },
      ],
    });
    expect(buildAssistantSpeakText(raw)).toBe('');
  });

  it('脏包络（合法前缀 + 尾部裸文本）按修复性解析提取收尾文本', () => {
    const good = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'tool', toolUseId: 't1', name: 'read_file', args: {}, result: 'ok', success: true },
        { type: 'text', text: '修复后的收尾。' },
      ],
    });
    expect(buildAssistantSpeakText(`${good}尾随垃圾`)).toBe('修复后的收尾。');
  });

  it('已有正式 outcome 文本时脏包络尾部垃圾不参与拼接', () => {
    const good = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'tool', toolUseId: 't1', name: 'begin_outcome', args: {}, result: 'ok', success: true },
        { type: 'text', text: '正式正文。' },
      ],
    });
    expect(buildAssistantSpeakText(`${good}尾随垃圾`)).toBe('正式正文。');
  });
});
