// info frameIdRewrite 单测：入站 CDP 事件主 frame id 改写（快速路径零拷贝 + 定向浅克隆）
// info 覆盖：顶层 frameId / frame.id / frame.parentId / context.auxData.frameId 四类改写字段、
// info 未命中返回同一引用（零拷贝）、命中不污染原始对象、多字段同时命中。

import { rewriteInboundEventParams, hasFrameRewriteHit } from './frameIdRewrite';

const TAB = 'tab-1';
const REAL = 'frame-real-1';

describe('hasFrameRewriteHit（待改写检测）', () => {
  test('无 frame 引用时不命中', () => {
    expect(hasFrameRewriteHit({ timestamp: 1 }, REAL)).toBe(false);
  });

  test('顶层 frameId / frame.id / frame.parentId / auxData.frameId 任一命中', () => {
    expect(hasFrameRewriteHit({ frameId: REAL }, REAL)).toBe(true);
    expect(hasFrameRewriteHit({ frame: { id: REAL } }, REAL)).toBe(true);
    expect(hasFrameRewriteHit({ frame: { parentId: REAL } }, REAL)).toBe(true);
    expect(
      hasFrameRewriteHit({ context: { auxData: { frameId: REAL } } }, REAL),
    ).toBe(true);
  });
});

describe('rewriteInboundEventParams（帧 id 改写）', () => {
  test('未命中时返回同一引用（零拷贝）', () => {
    const params = { timestamp: 123, frame: { id: 'other-frame' } };
    expect(rewriteInboundEventParams(TAB, REAL, params)).toBe(params);
  });

  test('顶层 frameId 命中改写为 tabId', () => {
    const out = rewriteInboundEventParams(TAB, REAL, { frameId: REAL }) as Record<string, unknown>;
    expect(out.frameId).toBe(TAB);
  });

  test('frame.id 命中改写且不污染原始对象', () => {
    const params = { frame: { id: REAL, name: 'x' } };
    const out = rewriteInboundEventParams(TAB, REAL, params) as Record<string, unknown>;
    const frame = out.frame as Record<string, unknown>;
    expect(frame.id).toBe(TAB);
    expect(frame.name).toBe('x');
    // info 原始对象未被修改（不可变性）
    expect((params.frame as Record<string, unknown>).id).toBe(REAL);
  });

  test('frame.parentId 命中改写', () => {
    const out = rewriteInboundEventParams(TAB, REAL, { frame: { id: 'sub', parentId: REAL } }) as Record<string, unknown>;
    const frame = out.frame as Record<string, unknown>;
    expect(frame.parentId).toBe(TAB);
    expect(frame.id).toBe('sub');
  });

  test('context.auxData.frameId 命中改写', () => {
    const out = rewriteInboundEventParams(TAB, REAL, {
      context: { id: 7, auxData: { frameId: REAL, isDefault: true } },
    }) as Record<string, unknown>;
    const context = out.context as Record<string, unknown>;
    const auxData = context.auxData as Record<string, unknown>;
    expect(auxData.frameId).toBe(TAB);
    expect(auxData.isDefault).toBe(true);
  });

  test('多字段同时命中全部改写', () => {
    const out = rewriteInboundEventParams(TAB, REAL, {
      frameId: REAL,
      frame: { id: REAL, parentId: REAL },
      context: { auxData: { frameId: REAL } },
    }) as Record<string, unknown>;
    expect(out.frameId).toBe(TAB);
    const frame = out.frame as Record<string, unknown>;
    expect(frame.id).toBe(TAB);
    expect(frame.parentId).toBe(TAB);
    const auxData = ((out.context as Record<string, unknown>).auxData) as Record<string, unknown>;
    expect(auxData.frameId).toBe(TAB);
  });

  test('非对象参数原样返回', () => {
    expect(rewriteInboundEventParams(TAB, REAL, null)).toBeNull();
    expect(rewriteInboundEventParams(TAB, REAL, undefined)).toBeUndefined();
  });
});
