/**
 * credentialRotationReset 测试（GAP-6）
 *
 * 覆盖：凭据变更后清 AiRuntimeCore.runtimeConfig 缓存 + 清鉴权轮换状态，
 * 两步各自失败不影响其余（幂等、可重复调用）。
 */

// info mock logger 避免 Electron 依赖链
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock AiRuntimeCore：仅需 clearConfigCache 可观测
const clearConfigCache = jest.fn();
jest.mock('../AiRuntimeCore', () => ({
  getAiRuntimeCore: () => ({ clearConfigCache }),
}));

// info mock authRotationFetch：仅需 clearAuthRotationState 可观测
const clearAuthRotationState = jest.fn();
jest.mock('../authRotationFetch', () => ({
  clearAuthRotationState,
}));

import { resetAccountStateOnCredentialChange } from '../credentialRotationReset';

beforeEach(() => {
  clearConfigCache.mockClear();
  clearAuthRotationState.mockClear();
});

describe('resetAccountStateOnCredentialChange', () => {
  it('凭据变更同时清 runtimeConfig 缓存与鉴权轮换状态', () => {
    resetAccountStateOnCredentialChange('test');
    expect(clearConfigCache).toHaveBeenCalledTimes(1);
    expect(clearAuthRotationState).toHaveBeenCalledTimes(1);
  });

  it('幂等：重复调用重复触发（两处挂载互为兜底无害）', () => {
    resetAccountStateOnCredentialChange('a');
    resetAccountStateOnCredentialChange('b');
    expect(clearConfigCache).toHaveBeenCalledTimes(2);
    expect(clearAuthRotationState).toHaveBeenCalledTimes(2);
  });

  it('clearConfigCache 抛错 → 鉴权轮换状态仍被清（两步独立）', () => {
    clearConfigCache.mockImplementation(() => {
      throw new Error('config boom');
    });
    expect(() => resetAccountStateOnCredentialChange('test')).not.toThrow();
    expect(clearAuthRotationState).toHaveBeenCalledTimes(1);
  });

  it('clearAuthRotationState 抛错 → runtimeConfig 缓存仍被清（两步独立）', () => {
    clearAuthRotationState.mockImplementation(() => {
      throw new Error('auth boom');
    });
    expect(() => resetAccountStateOnCredentialChange('test')).not.toThrow();
    expect(clearConfigCache).toHaveBeenCalledTimes(1);
  });
});
