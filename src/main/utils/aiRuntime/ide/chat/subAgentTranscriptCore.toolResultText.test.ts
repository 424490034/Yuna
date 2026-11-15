/**
 * subAgentTranscriptCore 工具结果文本单测：Error 结果必须保留错误原因。
 */

import {
  resolveToolResultDisplayText,
  toolResultMarkerLegacy,
} from './subAgentTranscriptCore';

describe('resolveToolResultDisplayText', () => {
  it('Error 结果取 message 而非空对象序列化', () => {
    expect(resolveToolResultDisplayText(new Error('磁盘写入失败'))).toBe('磁盘写入失败');
  });

  it('字符串与普通对象保持原有展示语义', () => {
    expect(resolveToolResultDisplayText('原始文本')).toBe('原始文本');
    expect(resolveToolResultDisplayText({ ok: false })).toBe('{"ok":false}');
    expect(resolveToolResultDisplayText(undefined)).toBe('');
  });
});

describe('toolResultMarkerLegacy', () => {
  it('失败 marker 包含错误文本', () => {
    const text = resolveToolResultDisplayText(new Error('权限不足'));
    expect(toolResultMarkerLegacy('write', text, false)).toContain('权限不足');
  });
});
