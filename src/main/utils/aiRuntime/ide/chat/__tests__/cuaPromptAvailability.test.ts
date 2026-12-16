// info CUA 提示词可用性纯函数单测：开关门控与 UI 运行时缺失判定
import { computeNoUiRuntime, isCuaAvailableForPrompt } from '../cuaPromptAvailability';

describe('cuaPromptAvailability', () => {
  it('浏览器与 CUA 均不可用时才视为缺少 UI 运行时', () => {
    expect(computeNoUiRuntime(false, false)).toBe(true);
    expect(computeNoUiRuntime(true, false)).toBe(false);
    expect(computeNoUiRuntime(false, true)).toBe(false);
    expect(computeNoUiRuntime(true, true)).toBe(false);
  });

  it('仅在 ui-cua 开关严格为 true 且 provider 就绪时判定 CUA 可用', () => {
    expect(isCuaAvailableForPrompt({ uiCuaEnabled: true, providerReady: true })).toBe(true);
    expect(isCuaAvailableForPrompt({ uiCuaEnabled: true, providerReady: false })).toBe(false);
    expect(isCuaAvailableForPrompt({ uiCuaEnabled: 'true', providerReady: true })).toBe(false);
    expect(isCuaAvailableForPrompt({ uiCuaEnabled: false, providerReady: true })).toBe(false);
  });
});
