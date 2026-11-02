/**
 * @jest-environment node
 */
// info 视觉兜底判定纯核单测：触发条件组合 / 互斥机制 / 自指防护 / 附件引用判定口径
import {
  decideVisionFallback,
  hasImageAttachmentRef,
  type VisionFallbackHistoryItemLike,
} from '../visionFallbackCore';

/** 构造带图片 blocks 的 user 消息（与落库 attachment 块形状一致） */
function userWithImageBlocks(): VisionFallbackHistoryItemLike {
  return {
    role: 'user',
    blocks: [
      {
        type: 'attachment',
        refs: [{ type: 'image', relPath: 'img/a.png', sha256: 'x' }],
      },
    ],
  };
}

describe('hasImageAttachmentRef', () => {
  it('blocks 内 attachment 引用 image 类型判定为带图', () => {
    expect(hasImageAttachmentRef(userWithImageBlocks())).toBe(true);
  });

  it('blocks 存在但无 image 引用判定为无图', () => {
    expect(
      hasImageAttachmentRef({
        role: 'user',
        blocks: [{ type: 'attachment', refs: [{ type: 'file', relPath: 'a.txt' }] }],
      }),
    ).toBe(false);
  });

  it('无 blocks 时回退 parts 扫描（旧记录兼容）', () => {
    expect(
      hasImageAttachmentRef({
        role: 'user',
        parts: [{ kind: 'image', relPath: 'img/a.png' }],
      }),
    ).toBe(true);
  });

  it('非 user 角色恒为无图', () => {
    expect(
      hasImageAttachmentRef({
        role: 'assistant',
        blocks: [{ type: 'attachment', refs: [{ type: 'image' }] }],
      }),
    ).toBe(false);
  });

  it('空消息判定为无图', () => {
    expect(hasImageAttachmentRef({ role: 'user' })).toBe(false);
    expect(hasImageAttachmentRef({ role: 'user', parts: [] })).toBe(false);
  });
});

describe('decideVisionFallback', () => {
  const fallbackId = 'm-vision';
  const entries = [
    { id: 'm-main', displayName: '主模型' },
    { id: fallbackId, displayName: '视觉王' },
  ];

  it('未配置兜底模型：恒不触发', () => {
    const history = [userWithImageBlocks()];
    expect(
      decideVisionFallback(history, { accountId: 'm-main' }, undefined, entries),
    ).toEqual({ useFallback: false });
    expect(
      decideVisionFallback(history, { accountId: 'm-main' }, '   ', entries),
    ).toEqual({ useFallback: false });
  });

  it('主模型已有视觉能力：不触发（与手动多模态开关互斥）', () => {
    const history = [userWithImageBlocks()];
    expect(
      decideVisionFallback(
        history,
        { accountId: 'm-main', capabilities: { supportsVision: true } },
        fallbackId,
        entries,
      ),
    ).toEqual({ useFallback: false });
  });

  it('当轮末条 user 无图片：不触发（纯文本轮回归主模型）', () => {
    const history: VisionFallbackHistoryItemLike[] = [
      userWithImageBlocks(),
      { role: 'assistant', content: 'done' },
      { role: 'user', parts: [] },
    ];
    expect(
      decideVisionFallback(history, { accountId: 'm-main' }, fallbackId, entries),
    ).toEqual({ useFallback: false });
  });

  it('兜底模型与主模型同条目：不触发（防自指）', () => {
    const history = [userWithImageBlocks()];
    expect(
      decideVisionFallback(history, { accountId: fallbackId }, fallbackId, entries),
    ).toEqual({ useFallback: false });
  });

  it('全部条件满足：触发并携带兜底条目 id 与展示名', () => {
    const history = [userWithImageBlocks()];
    const decision = decideVisionFallback(
      history,
      { accountId: 'm-main' },
      fallbackId,
      entries,
    );
    expect(decision).toEqual({
      useFallback: true,
      fallbackModelId: fallbackId,
      fallbackModelName: '视觉王',
    });
  });

  it('历史中间消息带图但末条无图：不触发（仅当轮图片判定）', () => {
    const history: VisionFallbackHistoryItemLike[] = [
      userWithImageBlocks(),
      { role: 'assistant', content: 'ok' },
      { role: 'user', content: '继续' },
    ];
    expect(
      decideVisionFallback(history, { accountId: 'm-main' }, fallbackId, entries),
    ).toEqual({ useFallback: false });
  });

  it('条目列表无兜底条目：仍触发，展示名回退条目 id', () => {
    const history = [userWithImageBlocks()];
    const decision = decideVisionFallback(history, { accountId: 'm-main' }, 'm-ghost', entries);
    expect(decision).toEqual({
      useFallback: true,
      fallbackModelId: 'm-ghost',
      fallbackModelName: 'm-ghost',
    });
  });

  it('displayName 为空白时回退条目 id', () => {
    const history = [userWithImageBlocks()];
    const decision = decideVisionFallback(
      history,
      { accountId: 'm-main' },
      fallbackId,
      [{ id: fallbackId, displayName: '   ' }],
    );
    expect(decision.fallbackModelName).toBe(fallbackId);
  });
});
