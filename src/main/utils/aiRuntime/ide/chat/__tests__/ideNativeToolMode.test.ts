/**
 * @jest-environment node
 */
// info 原生工具模式判定：legacy 模式下 xdev 开启仍必须走原生套件（xd:// 依赖 URL 分流）

const mockGetAiToolsMode = jest.fn();
const mockReadIdeXdevSettings = jest.fn();

jest.mock('../../../../ai/tools/ide/ideToolsConfig', () => ({
  getAiToolsMode: () => mockGetAiToolsMode(),
}));

jest.mock('../ideXdevSettingsCore', () => ({
  readIdeXdevSettings: () => mockReadIdeXdevSettings(),
}));

import { isIdeNativeToolMode } from '../ideNativeTools';

describe('isIdeNativeToolMode', () => {
  beforeEach(() => {
    mockGetAiToolsMode.mockReset();
    mockReadIdeXdevSettings.mockReset();
  });

  it('IDE 模式直接返回 true', () => {
    mockGetAiToolsMode.mockReturnValue('ide');
    mockReadIdeXdevSettings.mockReturnValue({ enabled: false });
    expect(isIdeNativeToolMode()).toBe(true);
  });

  it('legacy 模式下 xdev 开启仍返回 true', () => {
    mockGetAiToolsMode.mockReturnValue('legacy');
    mockReadIdeXdevSettings.mockReturnValue({ enabled: true });
    expect(isIdeNativeToolMode()).toBe(true);
  });

  it('legacy 模式且 xdev 关闭返回 false', () => {
    mockGetAiToolsMode.mockReturnValue('legacy');
    mockReadIdeXdevSettings.mockReturnValue({ enabled: false });
    expect(isIdeNativeToolMode()).toBe(false);
  });
});
