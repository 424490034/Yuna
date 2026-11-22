import {
  EMPTY_NATIVE_HOST_FORM,
  findNativeHostIdMismatches,
  resolveNativeHostIdForm,
} from '../hooks/nativeHostIds';

/** 固定扩展标识 */
const FIXED = {
  chrome: 'a'.repeat(32),
  edge: 'a'.repeat(32),
  firefox: 'download-bridge@yuna.local',
};

describe('原生主机扩展标识表单', () => {
  it('无已安装与探测结果时优先预填打包固定标识', () => {
    const result = resolveNativeHostIdForm({
      current: EMPTY_NATIVE_HOST_FORM,
      detected: EMPTY_NATIVE_HOST_FORM,
      installed: EMPTY_NATIVE_HOST_FORM,
      fixed: FIXED,
    });
    expect(result).toEqual(FIXED);
  });

  it('保留用户输入并优先使用探测到的扩展标识', () => {
    const result = resolveNativeHostIdForm({
      current: { chrome: 'b'.repeat(32), edge: '', firefox: '' },
      detected: { chrome: 'c'.repeat(32), edge: 'd'.repeat(32), firefox: '' },
      installed: { chrome: 'e'.repeat(32), edge: '', firefox: '' },
      fixed: FIXED,
    });
    expect(result.chrome).toBe('b'.repeat(32));
    expect(result.edge).toBe('d'.repeat(32));
    expect(result.firefox).toBe(FIXED.firefox);
  });

  it('识别 Chromium 与 Firefox 固定标识不一致', () => {
    expect(
      findNativeHostIdMismatches(
        {
          chrome: ['b'.repeat(32)],
          edge: [],
          firefox: ['other@yuna.local'],
        },
        FIXED,
      ),
    ).toEqual(['chrome', 'firefox']);
  });

  it('与固定标识一致时不报告不一致', () => {
    expect(
      findNativeHostIdMismatches(
        {
          chrome: [FIXED.chrome],
          edge: [FIXED.edge],
          firefox: [FIXED.firefox],
        },
        FIXED,
      ),
    ).toEqual([]);
  });
});
