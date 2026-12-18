/**
 * 请求体分段体积诊断测试：system/messages/tools 分段 + 工具结果/参数/推理/图片 base64 分项，
 * 预览中内联 base64 脱敏只留长度占位。
 */
import { describeRequestBodyForLog } from '../nativeLanguageModel';

describe('describeRequestBodyForLog 分段体积诊断', () => {
  it('输出分段字节与工具结果/调用参数/推理/图片分项', () => {
    const imageBase64 = 'A'.repeat(640);
    const body: Record<string, unknown> = {
      model: 'glm-5.3',
      messages: [
        { role: 'system', content: 'sys' },
        {
          role: 'assistant',
          content: '调用工具',
          reasoning_content: '推理正文',
          tool_calls: [
            {
              id: 't1',
              type: 'function',
              function: { name: 'read', arguments: '{"path":"a.ts"}' },
            },
          ],
        },
        { role: 'tool', tool_call_id: 't1', content: '工具结果正文' },
        {
          role: 'user',
          content: [
            { type: 'text', text: '看图' },
            { type: 'image_url', image_url: { url: `data:image/png;base64,${imageBase64}` } },
          ],
        },
      ],
      tools: [{ type: 'function', function: { name: 'read' } }],
      temperature: 0.7,
    };
    const summary = describeRequestBodyForLog(body);
    expect(summary).toContain('bodyBytes=');
    expect(summary).toContain('segments={system:0,messages:');
    expect(summary).toContain('tools:');
    expect(summary).toContain('other:');
    expect(summary).toContain('msgs=4');
    expect(summary).toContain('roleBytes={');
    expect(summary).toContain('toolResults={count:1,chars:6}');
    expect(summary).toContain('toolCalls={count:1,argsChars:15}');
    expect(summary).toContain('reasoningChars=4');
    expect(summary).toContain('images={count:1,base64Bytes:640}');
    // info 预览脱敏：不内联完整 base64，保留长度占位
    expect(summary).toContain('<base64:640>');
    expect(summary).not.toContain(imageBase64);
  });

  it('支持 Responses input 形态的 function_call / function_call_output / reasoning 统计', () => {
    const body: Record<string, unknown> = {
      model: 'gpt-5',
      instructions: '系统指令',
      input: [
        { type: 'reasoning', summary: [{ type: 'summary_text', text: '思考' }] },
        { type: 'function_call', call_id: 'c1', name: 'read', arguments: '{"p":1}' },
        { type: 'function_call_output', call_id: 'c1', output: '文件内容' },
        { role: 'user', content: [{ type: 'input_text', text: 'hi' }] },
      ],
    };
    const summary = describeRequestBodyForLog(body);
    expect(summary).toContain('msgs=4');
    expect(summary).toContain('toolResults={count:1,chars:4}');
    expect(summary).toContain('toolCalls={count:1,argsChars:7}');
    expect(summary).toContain('reasoningChars=2');
    expect(summary).toMatch(/segments=\{system:\d+/);
  });
});
