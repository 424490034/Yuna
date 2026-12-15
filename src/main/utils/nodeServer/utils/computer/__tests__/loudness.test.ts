/**
 * @jest-environment node
 */
// 音量工具保留资产回归：静音/取消静音与音量设置调用透传。
const mockSetMuted = jest.fn();
const mockSetVolume = jest.fn();
const mockGetVolume = jest.fn();
const mockGetMuted = jest.fn();

jest.mock('loudness', () => ({
  __esModule: true,
  default: {
    setMuted: (...args: unknown[]) => mockSetMuted(...args),
    setVolume: (...args: unknown[]) => mockSetVolume(...args),
    getVolume: (...args: unknown[]) => mockGetVolume(...args),
    getMuted: (...args: unknown[]) => mockGetMuted(...args),
  },
}));

import { getMuted, getVolume, setMuted, updateVolume } from '../loudness';

describe('电脑音量工具', () => {
  beforeEach(() => {
    mockSetMuted.mockReset().mockResolvedValue(undefined);
    mockSetVolume.mockReset().mockResolvedValue(undefined);
    mockGetVolume.mockReset();
    mockGetMuted.mockReset();
  });

  it('音量为 0 时仅静音，不调用音量设置', async () => {
    await updateVolume(0);
    expect(mockSetMuted).toHaveBeenCalledWith(true);
    expect(mockSetVolume).not.toHaveBeenCalled();
  });

  it('音量非 0 时先取消静音再设置数值（字符串数值转数字）', async () => {
    await updateVolume('35');
    expect(mockSetMuted).toHaveBeenCalledWith(false);
    expect(mockSetVolume).toHaveBeenCalledWith(35);
  });

  it('查询音量与静音状态透传结果', async () => {
    mockGetVolume.mockResolvedValue(42);
    mockGetMuted.mockResolvedValue(true);
    await expect(getVolume()).resolves.toBe(42);
    await expect(getMuted()).resolves.toBe(true);
  });

  it('setMuted 透传目标状态', async () => {
    await setMuted(false);
    expect(mockSetMuted).toHaveBeenCalledWith(false);
  });
});
