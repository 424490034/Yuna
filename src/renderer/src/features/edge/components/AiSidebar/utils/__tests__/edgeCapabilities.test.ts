// info Edge capabilities 归一化测试：权限模式识别、非法值与未支持字段显式上报
import {
  isEdgeAutoApproveCapability,
  normalizeEdgeCapabilities,
} from '../edgeCapabilities';

describe('edgeCapabilities', () => {
  it('识别 permissionMode=auto 为自动审批', () => {
    expect(normalizeEdgeCapabilities({ permissionMode: 'auto' })).toEqual({
      permissionMode: 'auto',
      unsupportedKeys: [],
    });
    expect(isEdgeAutoApproveCapability({ permissionMode: 'auto' })).toBe(true);
  });

  it('ask/explore 不触发自动审批', () => {
    expect(normalizeEdgeCapabilities({ permissionMode: 'ask' }).permissionMode).toBe('ask');
    expect(normalizeEdgeCapabilities({ permissionMode: 'explore' }).permissionMode).toBe('explore');
    expect(isEdgeAutoApproveCapability({ permissionMode: 'ask' })).toBe(false);
    expect(isEdgeAutoApproveCapability({})).toBe(false);
  });

  it('非法 permissionMode 值显式标记为未支持', () => {
    expect(normalizeEdgeCapabilities({ permissionMode: 'bypass' })).toEqual({
      permissionMode: null,
      unsupportedKeys: ['permissionMode'],
    });
  });

  it('其余字段不静默丢弃，统一列入未支持清单', () => {
    expect(
      normalizeEdgeCapabilities({
        permissionMode: 'auto',
        webSearch: true,
        reasoningEffort: 'high',
        ignored: undefined,
      }),
    ).toEqual({
      permissionMode: 'auto',
      unsupportedKeys: ['webSearch', 'reasoningEffort'],
    });
  });

  it('缺省 capabilities 返回空结果', () => {
    expect(normalizeEdgeCapabilities()).toEqual({
      permissionMode: null,
      unsupportedKeys: [],
    });
  });
});
