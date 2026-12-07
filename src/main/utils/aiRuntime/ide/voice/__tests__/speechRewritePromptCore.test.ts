/**
 * speechRewritePromptCore.test — 朗读口语化改写提示与结果解析
 * @jest-environment node
 */
import {
  SPEECH_REWRITE_SYSTEM_PROMPT,
  buildSpeechRewritePrompt,
  parseSpeechRewriteResult,
  rewriteSpeechTextWithLlm,
  type SpeechRewriteGenerateInput,
} from '../speechRewritePromptCore';

describe('SPEECH_REWRITE_SYSTEM_PROMPT', () => {
  it('包含不朗读语法、不朗读 URL、空输出等关键约束', () => {
    expect(SPEECH_REWRITE_SYSTEM_PROMPT).toContain('不要 Markdown');
    expect(SPEECH_REWRITE_SYSTEM_PROMPT).toContain('URL');
    expect(SPEECH_REWRITE_SYSTEM_PROMPT).toContain('纯代码、表格或标记：返回空');
  });
});

describe('buildSpeechRewritePrompt', () => {
  it('系统提示固定，用户提示包含原文', () => {
    const prompt = buildSpeechRewritePrompt({ text: '已完成重构' });
    expect(prompt.system).toBe(SPEECH_REWRITE_SYSTEM_PROMPT);
    expect(prompt.prompt).toContain('已完成重构');
  });

  it('超长输入按上限截断', () => {
    const prompt = buildSpeechRewritePrompt({ text: 'x'.repeat(50), maxChars: 10 });
    expect(prompt.prompt).toContain('x'.repeat(10));
    expect(prompt.prompt).not.toContain('x'.repeat(11));
  });
});

describe('parseSpeechRewriteResult', () => {
  it('剥离整体代码围栏', () => {
    expect(parseSpeechRewriteResult('```text\n第一句话\n```')).toBe('第一句话');
  });

  it('剥离整段包裹引号', () => {
    expect(parseSpeechRewriteResult('“这是口语版”')).toBe('这是口语版');
    expect(parseSpeechRewriteResult('「中文引号」')).toBe('中文引号');
  });

  it('剥离开头标签', () => {
    expect(parseSpeechRewriteResult('口头版：先改配置')).toBe('先改配置');
  });

  it('把多行空白折叠为单行口语', () => {
    expect(parseSpeechRewriteResult('第一段\n\n  第二段  ')).toBe('第一段 第二段');
  });

  it('空内容返回空串', () => {
    expect(parseSpeechRewriteResult('')).toBe('');
    expect(parseSpeechRewriteResult('   \n  ')).toBe('');
  });
});

describe('rewriteSpeechTextWithLlm', () => {
  it('用构建好的提示调用生成函数并返回清理结果', async () => {
    const captures: SpeechRewriteGenerateInput[] = [];
    const generate = async (input: SpeechRewriteGenerateInput): Promise<string> => {
      captures.push(input);
      return '```\n先说结论，然后再说细节\n```';
    };

    const result = await rewriteSpeechTextWithLlm({ text: '先说结论，然后再说细节', generate });

    expect(result).toBe('先说结论，然后再说细节');
    expect(captures).toHaveLength(1);
    expect(captures[0]?.system).toBe(SPEECH_REWRITE_SYSTEM_PROMPT);
    expect(captures[0]?.prompt).toContain('先说结论');
    expect(captures[0]?.temperature).toBe(0);
  });

  it('空输入直接返回 null 且不调用生成函数', async () => {
    let called = false;
    const generate = async (): Promise<string> => {
      called = true;
      return '不应被使用';
    };

    const result = await rewriteSpeechTextWithLlm({ text: '   ', generate });

    expect(result).toBeNull();
    expect(called).toBe(false);
  });

  it('生成失败时返回 null 供调用方回退', async () => {
    const generate = async (): Promise<string> => {
      throw new Error('模型不可用');
    };

    await expect(rewriteSpeechTextWithLlm({ text: '任意内容', generate })).resolves.toBeNull();
  });

  it('模型输出为空时返回 null', async () => {
    const generate = async (): Promise<string> => '   ';

    await expect(rewriteSpeechTextWithLlm({ text: '任意内容', generate })).resolves.toBeNull();
  });

  it('输出超过上限时截断', async () => {
    const generate = async (): Promise<string> => '这是一段很长的口语内容';

    const result = await rewriteSpeechTextWithLlm({ text: '原文', generate, maxOutputChars: 3 });

    expect(result).toBe('这是一');
  });
});
