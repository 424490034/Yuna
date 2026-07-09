/**
 * @jest-environment node
 */
// info tracePreference 单元测试
// info Y11 修复验证：共享偏好读取模块的优先级逻辑
// info 优先级：用户显式设置（IsTraceEnabled） > isDevelopment 构建常量

// info mock isDevelopment 构建常量（路径：runtime/__tests__/ → 4 个 ../ → config/）
jest.mock('../../../../../config/config', () => ({
  isDevelopment: false,
}));

// info mock ElectronControlModel 单例（路径：runtime/__tests__/ → 3 个 ../ → nodeServer/store/electron/control）
const mockQuery = jest.fn();
jest.mock('../../../../nodeServer/store/electron/control', () => ({
  ElectronControlModel: {
    query: mockQuery,
  },
}));

// info 真实 ElectronControlKey enum（无需 mock，类型 only）
import { isTracePreferenceEnabled } from '../tracePreference';
import { ElectronControlKey } from '../../../../nodeServer/types/electron/control';

describe('tracePreference.isTracePreferenceEnabled 优先级逻辑', () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  // info AC-01: 用户偏好 true → 返回 true（用户显式开启优先）
  it('用户偏好为 true 时返回 true', () => {
    mockQuery.mockReturnValue(true);
    expect(isTracePreferenceEnabled()).toBe(true);
    expect(mockQuery).toHaveBeenCalledWith(ElectronControlKey.IsTraceEnabled);
  });

  // info AC-02: 用户偏好 false → 返回 false（用户显式关闭优先）
  it('用户偏好为 false 时返回 false', () => {
    mockQuery.mockReturnValue(false);
    expect(isTracePreferenceEnabled()).toBe(false);
  });

  // info AC-03: 用户偏好 undefined + isDevelopment false → fallback 为 false（生产构建默认关闭）
  // info 此用例隐含验证 fallback 逻辑：用户未设置时退回 isDevelopment 常量
  it('用户偏好未设置时 fallback 到 isDevelopment', () => {
    mockQuery.mockReturnValue(undefined);
    expect(isTracePreferenceEnabled()).toBe(false);
  });

  // info AC-04: 用户偏好 null（store 未初始化）→ fallback 为 isDevelopment
  it('用户偏好为 null 时 fallback 到 isDevelopment', () => {
    mockQuery.mockReturnValue(null);
    expect(isTracePreferenceEnabled()).toBe(false);
  });

  // info AC-05: 用户偏好空字符串 → fallback 为 isDevelopment
  it('用户偏好为空字符串时 fallback 到 isDevelopment', () => {
    mockQuery.mockReturnValue('');
    expect(isTracePreferenceEnabled()).toBe(false);
  });
});
