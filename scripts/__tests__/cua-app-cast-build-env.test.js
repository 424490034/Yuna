// Windows app-cast helper 构建环境兼容参数用例。
const {
  WINDOWS_COROUTINE_COMPAT_FLAG,
  withWindowsCoroutineCompat,
} = require('../cua-app-cast-build-env.cjs');

describe('Windows app-cast helper 构建环境', () => {
  it('未设置 CL 时为 Windows 环境追加兼容宏', () => {
    const environment = withWindowsCoroutineCompat({ PATH: 'C:/tools' }, 'win32');
    expect(environment.CL).toBe(WINDOWS_COROUTINE_COMPAT_FLAG);
    expect(environment.PATH).toBe('C:/tools');
  });

  it('已有 CL 参数时保留原参数并追加兼容宏', () => {
    const environment = withWindowsCoroutineCompat(
      { CL: '/W4 /D_EXISTING' },
      'win32',
    );
    expect(environment.CL).toBe(
      `/W4 /D_EXISTING ${WINDOWS_COROUTINE_COMPAT_FLAG}`,
    );
  });

  it('兼容宏已存在时不重复追加', () => {
    const source = { CL: `/MP ${WINDOWS_COROUTINE_COMPAT_FLAG}` };
    expect(withWindowsCoroutineCompat(source, 'win32')).toBe(source);
  });

  it('非 Windows 平台保持原环境引用', () => {
    const source = { CL: '/W4' };
    expect(withWindowsCoroutineCompat(source, 'darwin')).toBe(source);
  });
});
