/** @jest-environment node */

import {
  findExecutablesOnPath,
  isWindowsStoreAlias,
  resolveDefaultInterpreterCandidates,
  systemPythonCandidates,
} from '../pythonInterpreterDiscoveryCore';

// 构造仅命中给定集合的文件存在判定
function existsIn(files: readonly string[]): (file: string) => boolean {
  const set = new Set(files.map((file) => file.toLowerCase()));
  return (file) => set.has(file.toLowerCase());
}

describe('Python 解释器发现', () => {
  it('枚举 PATH 上某个命令的全部可执行文件', () => {
    const files = ['/usr/bin/python3', '/usr/local/bin/python3'];
    const found = findExecutablesOnPath('python3', {
      env: { PATH: '/usr/bin:/bin:/usr/local/bin' },
      platform: 'linux',
      fileExists: existsIn(files),
    });
    expect(found).toEqual(files);
  });

  it('非 Windows 保持 python3 先于 python', () => {
    const files = ['/usr/bin/python', '/usr/bin/python3'];
    const found = systemPythonCandidates({
      env: { PATH: '/usr/bin' },
      platform: 'linux',
      fileExists: existsIn(files),
    });
    expect(found).toEqual(['/usr/bin/python3', '/usr/bin/python']);
  });

  it('Windows 下 Store 别名排到末位但保留', () => {
    const storeAlias = 'C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe';
    const realPython = 'C:\\Python311\\python.exe';
    const realPython3 = 'C:\\Python311\\python3.exe';
    const files = [storeAlias, realPython, realPython3];
    const found = systemPythonCandidates({
      env: { PATH: 'C:\\Python311;C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps' },
      platform: 'win32',
      fileExists: existsIn(files),
    });
    expect(found).toEqual([realPython3, realPython, storeAlias]);
    expect(found[found.length - 1]).toBe(storeAlias);
  });

  it('识别 WindowsApps 别名路径', () => {
    expect(isWindowsStoreAlias('C:\\WindowsApps\\python.exe')).toBe(true);
    expect(isWindowsStoreAlias('/usr/bin/python3')).toBe(false);
  });

  it('未发现解释器时回落到命令字面量', () => {
    expect(
      resolveDefaultInterpreterCandidates(['python3', 'python'], {
        env: { PATH: '/empty' },
        platform: 'linux',
        fileExists: () => false,
      }),
    ).toEqual(['python3', 'python']);
  });
});
