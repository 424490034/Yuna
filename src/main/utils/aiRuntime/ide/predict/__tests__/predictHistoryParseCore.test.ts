/**
 * 预测历史解析核心测试：记录形状、格式识别、归一化、占位符、斜杠命令与畸形行。
 */

import { detectHistoryFormat, normalizeHistoryPrompt, parseHistoryLine } from '../predictHistoryParseCore';

describe('predictHistoryParseCore 格式识别', () => {
  it('按扩展名识别 jsonl 与纯文本并支持显式覆盖', () => {
    expect(detectHistoryFormat({ path: 'history.jsonl' })).toBe('jsonl');
    expect(detectHistoryFormat({ path: 'history.ndjson' })).toBe('jsonl');
    expect(detectHistoryFormat({ path: 'prompts.txt' })).toBe('text');
    expect(detectHistoryFormat({ path: 'prompts.log' })).toBe('text');
    expect(detectHistoryFormat({ path: 'history.jsonl', format: 'text' })).toBe('text');
  });
});

describe('predictHistoryParseCore 文本归一化', () => {
  it('折叠空白、去除占位符并裁剪长度', () => {
    expect(normalizeHistoryPrompt('  please   refactor\n the\tparser  ', 200)).toBe('please refactor the parser');
    expect(normalizeHistoryPrompt('keep [Pasted text #3 lines] this', 200)).toBe('keep this');
    expect(normalizeHistoryPrompt('keep [Image #2] this', 200)).toBe('keep this');
    expect(normalizeHistoryPrompt('abcdefghij', 4)).toBe('abcd');
  });

  it('丢弃空文本与斜杠命令', () => {
    expect(normalizeHistoryPrompt('   \n\t ', 200)).toBeNull();
    expect(normalizeHistoryPrompt('/clear', 200)).toBeNull();
    expect(normalizeHistoryPrompt(' /compact', 200)).toBeNull();
  });
});

describe('predictHistoryParseCore 记录解析', () => {
  it('从 display、text、prompt、message 与纯字符串中提取提示', () => {
    expect(parseHistoryLine('{"display":"hello world"}', 'jsonl', 200)).toEqual({ prompt: 'hello world', malformed: false });
    expect(parseHistoryLine('{"text":"codex text"}', 'jsonl', 200)).toEqual({ prompt: 'codex text', malformed: false });
    expect(parseHistoryLine('{"prompt":"generic prompt"}', 'jsonl', 200)).toEqual({
      prompt: 'generic prompt',
      malformed: false,
    });
    expect(parseHistoryLine('{"message":"message text"}', 'jsonl', 200)).toEqual({
      prompt: 'message text',
      malformed: false,
    });
    expect(parseHistoryLine('"plain json string"', 'jsonl', 200)).toEqual({
      prompt: 'plain json string',
      malformed: false,
    });
  });

  it('纯文本格式逐行作为提示', () => {
    expect(parseHistoryLine('  fix   the bug  ', 'text', 200)).toEqual({ prompt: 'fix the bug', malformed: false });
    expect(parseHistoryLine('/help', 'text', 200)).toEqual({ prompt: null, malformed: false });
  });

  it('畸形 JSON、非字符串字段与空行被安全忽略', () => {
    expect(parseHistoryLine('{"display":', 'jsonl', 200)).toEqual({ prompt: null, malformed: true });
    expect(parseHistoryLine('{"text":42}', 'jsonl', 200)).toEqual({ prompt: null, malformed: false });
    expect(parseHistoryLine('{"nested":{"text":"x"}}', 'jsonl', 200)).toEqual({ prompt: null, malformed: false });
    expect(parseHistoryLine('', 'jsonl', 200)).toEqual({ prompt: null, malformed: false });
    expect(parseHistoryLine('   ', 'text', 200)).toEqual({ prompt: null, malformed: false });
  });
});
