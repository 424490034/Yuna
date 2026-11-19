/**
 * 入站凭据还原边界：只还原 assistant 与模型摘要，用户/工具内容保持原文。
 */
import { restoreInboundMessages, isInboundRestorableMessage } from '../messageTransformCore';

/** 测试占位符 */
const PLACEHOLDER = '<secret:api-key:deadbeefdeadbeef>';

/** 测试还原函数：只认测试占位符 */
function restore(text: string): string {
  return text.split(PLACEHOLDER).join('sk-live-secret');
}

describe('messageTransformCore', () => {
  it('assistant 正文还原占位符', () => {
    const source = [{ role: 'assistant', content: `调用 ${PLACEHOLDER} 完成` }];
    const result = restoreInboundMessages(source, restore);
    expect(result[0]?.content).toBe('调用 sk-live-secret 完成');
  });

  it('user 与 toolResult 正文永不被还原', () => {
    const source = [
      { role: 'user', content: `用户输入 ${PLACEHOLDER}` },
      { role: 'toolResult', content: `工具输出 ${PLACEHOLDER}` },
    ];
    const result = restoreInboundMessages(source, restore);
    expect(result).toBe(source);
    expect(result[0]?.content).toContain(PLACEHOLDER);
    expect(result[1]?.content).toContain(PLACEHOLDER);
  });

  it('模型撰写的压缩摘要可还原，含折叠态摘要', () => {
    const source = [
      {
        role: 'user',
        content: `摘要正文 ${PLACEHOLDER}`,
        meta: { compaction: { level: 'summary', displaySummary: `预览 ${PLACEHOLDER}` } },
      },
    ];
    const result = restoreInboundMessages(source, restore);
    expect(result[0]?.content).toBe('摘要正文 sk-live-secret');
    expect(result[0]?.meta?.compaction?.displaySummary).toBe('预览 sk-live-secret');
  });

  it('fallback/budget 提示不还原，避免把本地文案当模型内容', () => {
    const source = [
      {
        role: 'user',
        content: `占位提示 ${PLACEHOLDER}`,
        meta: { compaction: { level: 'fallback' } },
      },
      {
        role: 'user',
        content: `预算提示 ${PLACEHOLDER}`,
        meta: { compaction: { level: 'budget' } },
      },
    ];
    const result = restoreInboundMessages(source, restore);
    expect(result).toBe(source);
  });

  it('结构化文本块仅替换文本字段并保留无变化引用', () => {
    const source = [
      { role: 'assistant', content: [{ type: 'text', text: PLACEHOLDER }, { type: 'image', data: 'x' }] },
      { role: 'assistant', content: [{ type: 'text', text: '无需还原' }] },
    ];
    const result = restoreInboundMessages(source, restore);
    expect(result[0]?.content).toEqual([
      { type: 'text', text: 'sk-live-secret' },
      { type: 'image', data: 'x' },
    ]);
    expect(result[1]).toBe(source[1]);
    expect(isInboundRestorableMessage({ role: 'user' })).toBe(false);
    expect(isInboundRestorableMessage({ role: 'assistant' })).toBe(true);
  });
});
