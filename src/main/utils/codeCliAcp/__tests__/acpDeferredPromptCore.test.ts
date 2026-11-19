/**
 * @jest-environment node
 */
// info ACP 跨 prompt 后台结果合并测试：前置注入、空结果丢弃、重复不重复注入

import { mergeAcpDeferredPromptBlocks } from '../acpDeferredPromptCore';

describe('mergeAcpDeferredPromptBlocks', () => {
  it('暂存结果作为前置块并入下一轮用户输入', () => {
    const blocks = mergeAcpDeferredPromptBlocks([{ type: 'text', text: '用户问题' }], ['后台结果 A']);
    expect(blocks).toEqual([
      { type: 'text', text: '后台结果 A' },
      { type: 'text', text: '用户问题' },
    ]);
  });

  it('空结果与重复结果只注入一次', () => {
    const blocks = mergeAcpDeferredPromptBlocks(
      [{ type: 'text', text: '用户问题' }],
      ['  ', '结果', '结果'],
    );
    expect(blocks).toEqual([
      { type: 'text', text: '结果' },
      { type: 'text', text: '用户问题' },
    ]);
  });

  it('无暂存结果时原样返回用户输入', () => {
    const input = [{ type: 'text' as const, text: '用户问题' }];
    expect(mergeAcpDeferredPromptBlocks(input, [])).toEqual(input);
  });
});
