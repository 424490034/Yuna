import {
  isIdeModelMultimodalEnabled,
  resolveIdeMultimodalVisionOverride,
  type IdeMultimodalSettingsSnapshotShape,
} from '../modelMultimodalCore';

/** 构造设置快照（仅测试所需字段） */
const makeSnapshot = (
  multimodal?: Record<string, unknown>,
): IdeMultimodalSettingsSnapshotShape => ({
  models: {
    ...(multimodal ? { multimodalByModelId: multimodal } : {}),
  },
});

describe('isIdeModelMultimodalEnabled 多模态开关纯核心', () => {
  it('仅严格布尔 true 视为开启，缺省与脏值一律关闭', () => {
    expect(isIdeModelMultimodalEnabled('m1', makeSnapshot({ m1: true }))).toBe(true);
    expect(isIdeModelMultimodalEnabled('m1', makeSnapshot({ m1: false }))).toBe(false);
    expect(isIdeModelMultimodalEnabled('m1', makeSnapshot({ m1: 'true' }))).toBe(false);
    expect(isIdeModelMultimodalEnabled('m1', makeSnapshot({ m1: 1 }))).toBe(false);
    expect(isIdeModelMultimodalEnabled('m1', makeSnapshot())).toBe(false);
    expect(isIdeModelMultimodalEnabled('m1', undefined)).toBe(false);
  });

  it('开关仅作用于对应模型条目', () => {
    const snapshot = makeSnapshot({ other: true });
    expect(isIdeModelMultimodalEnabled('m1', snapshot)).toBe(false);
  });

  it('空条目 id 不命中任何开关', () => {
    expect(isIdeModelMultimodalEnabled('', makeSnapshot({ '': true }))).toBe(false);
  });

  it('GLM 5.3 系列默认按多模态开启', () => {
    expect(isIdeModelMultimodalEnabled('glm-5.3-flash', makeSnapshot())).toBe(true);
    expect(isIdeModelMultimodalEnabled('ocm-custom-custom8a-glm-5.3', undefined)).toBe(true);
    expect(isIdeModelMultimodalEnabled('glm-5.2', makeSnapshot())).toBe(false);
  });

  it('用户显式配置优先于 GLM 默认值', () => {
    expect(
      isIdeModelMultimodalEnabled('glm-5.3-flash', makeSnapshot({ 'glm-5.3-flash': false })),
    ).toBe(false);
  });
});

describe('resolveIdeMultimodalVisionOverride 视觉能力覆盖', () => {
  it('开启时返回 supportsVision 覆盖', () => {
    expect(resolveIdeMultimodalVisionOverride('m1', makeSnapshot({ m1: true }))).toEqual({
      supportsVision: true,
    });
  });

  it('关闭时返回 undefined（不注入 capabilities，保留下游既有口径）', () => {
    expect(resolveIdeMultimodalVisionOverride('m1', makeSnapshot())).toBeUndefined();
    expect(
      resolveIdeMultimodalVisionOverride('m1', makeSnapshot({ m1: false })),
    ).toBeUndefined();
  });
});
