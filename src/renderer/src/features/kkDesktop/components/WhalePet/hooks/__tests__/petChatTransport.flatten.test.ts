/**
 * petChatTransport 助手内容扁平化测试。
 * 覆盖：结构化 _asyncAssistant 包络、{content} 包裹、数组、纯文本直通。
 */
import { flattenAssistantContent } from '../petChatTransport';

/** 结构化助手包络（与落库格式同构） */
const wrapStructured = (parts: unknown[]): string =>
  JSON.stringify({ _asyncAssistant: 1, v: 1, parts });

describe('flattenAssistantContent', () => {
  it('结构化包络只取出文本块，工具块与协议字段不外泄', () => {
    const raw = wrapStructured([
      { type: 'text', text: '好的，' },
      {
        type: 'tool',
        toolUseId: 'call-1',
        name: 'glob',
        args: { pattern: '*.ts' },
        result: '{"files":["a.ts"]}',
        success: true,
      },
      { type: 'text', text: '已为你找到文件。' },
    ]);
    const flattened = flattenAssistantContent(raw);
    expect(flattened).toBe('好的，已为你找到文件。');
    expect(flattened).not.toContain('_asyncAssistant');
    expect(flattened).not.toContain('toolUseId');
    expect(flattened).not.toContain('files');
  });

  it('{content} 包裹与数组节点递归展平', () => {
    expect(flattenAssistantContent({ content: [{ type: 'text', text: '甲' }, '乙'] })).toBe('甲乙');
    expect(flattenAssistantContent(['丙', { text: '丁' }])).toBe('丙丁');
  });

  it('纯文本原样返回且裁掉首尾空白', () => {
    expect(flattenAssistantContent('  你好呀  ')).toBe('你好呀');
    expect(flattenAssistantContent('')).toBe('');
    expect(flattenAssistantContent(null)).toBe('');
  });
});
