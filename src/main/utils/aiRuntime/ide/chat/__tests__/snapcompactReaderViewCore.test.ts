import { selectSnapcompactReaderView } from '../snapcompactReaderViewCore';

const FRAME_BLOCKS = [
  { type: 'text' as const, text: '摘要边缘' },
  { type: 'image' as const, data: 'AAAA', mimeType: 'image/png' },
];
const TEXT_BLOCKS = [{ type: 'text' as const, text: '归档正文' }];

describe('selectSnapcompactReaderView', () => {
  it('视觉读取方走图像线（帧 + 规范摘要）', () => {
    const view = selectSnapcompactReaderView({
      supportsVision: true,
      blocks: FRAME_BLOCKS,
      textBlocks: TEXT_BLOCKS,
      textSummary: '文本视图摘要',
    });
    expect(view.blocks).toEqual(FRAME_BLOCKS);
    expect(view.summary).toBeUndefined();
  });

  it('非视觉读取方走文本线（文本块 + 文本摘要）', () => {
    const view = selectSnapcompactReaderView({
      supportsVision: false,
      blocks: FRAME_BLOCKS,
      textBlocks: TEXT_BLOCKS,
      textSummary: '文本视图摘要',
    });
    expect(view.blocks).toEqual(TEXT_BLOCKS);
    expect(view.summary).toBe('文本视图摘要');
  });

  it('非视觉且无文本块时仅替换摘要，绝不注入帧', () => {
    const view = selectSnapcompactReaderView({
      supportsVision: false,
      blocks: FRAME_BLOCKS,
      textSummary: '文本视图摘要',
    });
    expect(view.blocks).toEqual([]);
    expect(view.summary).toBe('文本视图摘要');
  });

  it('非视觉且无文本视图时回退规范摘要（不注入帧）', () => {
    const view = selectSnapcompactReaderView({
      supportsVision: false,
      blocks: FRAME_BLOCKS,
    });
    expect(view.blocks).toEqual([]);
    expect(view.summary).toBeUndefined();
  });
});
