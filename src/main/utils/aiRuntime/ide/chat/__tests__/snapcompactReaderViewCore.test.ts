import {
  preflightSnapcompactReaderView,
  selectSnapcompactReaderView,
} from '../snapcompactReaderViewCore';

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

describe('preflightSnapcompactReaderView · 压缩期一次扫描', () => {
  /** 固定字符口径计数（1 token / 字符），便于断言账目 */
  const countTokens = (text: string): number => text.length;

  it('视觉读取方选择图像线，账目含摘要与图片 token', () => {
    const preflight = preflightSnapcompactReaderView({
      supportsVision: true,
      blocks: FRAME_BLOCKS,
      textBlocks: TEXT_BLOCKS,
      textSummary: '文本视图摘要',
      estimatedImageTokens: 900,
      countTokens,
    });
    expect(preflight.viewKind).toBe('image');
    expect(preflight.imageFrameCount).toBe(1);
    expect(preflight.textBlockCount).toBe(1);
    expect(preflight.estimatedImageTokens).toBe(900);
    expect(preflight.summaryTokens).toBe(0);
    expect(preflight.injectedTokens).toBe('摘要边缘'.length + 900);
    expect(preflight.readable).toBe(true);
  });

  it('非视觉读取方选择文本线，图片 token 归零且文本块计入', () => {
    const preflight = preflightSnapcompactReaderView({
      supportsVision: false,
      blocks: FRAME_BLOCKS,
      textBlocks: TEXT_BLOCKS,
      textSummary: '文本视图摘要',
      estimatedImageTokens: 900,
      countTokens,
    });
    expect(preflight.viewKind).toBe('text');
    expect(preflight.imageFrameCount).toBe(0);
    expect(preflight.estimatedImageTokens).toBe(0);
    expect(preflight.summaryTokens).toBe('文本视图摘要'.length);
    expect(preflight.injectedTokens).toBe('文本视图摘要'.length + '归档正文'.length);
    expect(preflight.readable).toBe(true);
  });

  it('非视觉且无文本视图时视图为空，摘要由调用方兜底且不注入帧', () => {
    const preflight = preflightSnapcompactReaderView({
      supportsVision: false,
      blocks: FRAME_BLOCKS,
      countTokens,
    });
    expect(preflight.view.blocks).toEqual([]);
    expect(preflight.view.summary).toBeUndefined();
    expect(preflight.estimatedImageTokens).toBe(0);
    expect(preflight.injectedTokens).toBe(0);
    // info 视图本身无内容：调用方以规范摘要兜底，不判为注入内容可读
    expect(preflight.readable).toBe(false);
  });

  it('跨重启恢复的文本摘要单独存在时仍可读', () => {
    const preflight = preflightSnapcompactReaderView({
      supportsVision: false,
      blocks: FRAME_BLOCKS,
      textSummary: '恢复后的文本摘要',
      countTokens,
    });
    expect(preflight.readable).toBe(true);
    expect(preflight.injectedTokens).toBe('恢复后的文本摘要'.length);
  });

  it('预检结果与直接选择视图逐块一致（同一次扫描不产生分叉）', () => {
    const input = {
      supportsVision: false,
      blocks: FRAME_BLOCKS,
      textBlocks: TEXT_BLOCKS,
      textSummary: '文本视图摘要',
    };
    const preflight = preflightSnapcompactReaderView(input);
    expect(preflight.view).toEqual(selectSnapcompactReaderView(input));
  });
});
