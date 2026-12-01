const path = require('node:path');
const {
  resolveTarget,
  getEngineArch,
  getTargetResourceChecks,
} = require('../package-target.cjs');

// 默认使用当前宿主平台与架构
describe('resolveTarget 默认目标', () => {
  test('Windows x64 默认生成单平台单架构参数', () => {
    const target = resolveTarget([], 'win32', 'x64');

    expect(target.platformKey).toBe('win');
    expect(target.platformId).toBe('win32');
    expect(target.arch).toBe('x64');
    expect(target.electronArgs).toEqual(['--win', '--x64']);
  });

  test('macOS arm64 默认保持宿主架构', () => {
    const target = resolveTarget([], 'darwin', 'arm64');

    expect(target.platformKey).toBe('mac');
    expect(target.platformId).toBe('darwin');
    expect(target.arch).toBe('arm64');
    expect(target.electronArgs).toEqual(['--mac', '--arm64']);
  });
});

// 跨平台打包默认使用目标平台的 x64 架构
describe('resolveTarget 跨平台目标', () => {
  test('Windows 宿主指定 macOS 时默认 x64', () => {
    const target = resolveTarget(['--mac'], 'win32', 'x64');

    expect(target.platformId).toBe('darwin');
    expect(target.arch).toBe('x64');
  });

  test('显式架构参数覆盖默认架构', () => {
    const target = resolveTarget(['--linux', '--arm64'], 'win32', 'x64');

    expect(target.platformId).toBe('linux');
    expect(target.arch).toBe('arm64');
    expect(target.electronArgs).toEqual(['--linux', '--arm64']);
  });

  test('Windows ia32 使用对应 electron-builder 参数', () => {
    const target = resolveTarget(['--win', '--ia32'], 'linux', 'x64');

    expect(target.arch).toBe('ia32');
    expect(target.electronArgs).toEqual(['--win', '--ia32']);
  });
});

// 非法组合必须直接失败，避免误打多平台产物
describe('resolveTarget 参数校验', () => {
  test('拒绝同时指定多个平台', () => {
    expect(() => resolveTarget(['--win', '--mac'], 'win32', 'x64')).toThrow(
      '一次只能打包一个平台',
    );
  });

  test('拒绝同时指定多个架构', () => {
    expect(() => resolveTarget(['--x64', '--arm64'], 'win32', 'x64')).toThrow(
      '一次只能指定一个架构',
    );
  });

  test('拒绝目标平台不支持的架构', () => {
    expect(() => resolveTarget(['--mac', '--ia32'], 'win32', 'x64')).toThrow(
      'macOS 不支持架构 ia32',
    );
  });
});

// 引擎架构映射与运行时目录规则保持一致
describe('getEngineArch', () => {
  test('Windows arm64 复用 x64 引擎', () => {
    expect(getEngineArch('win32', 'arm64')).toBe('x64');
  });

  test('macOS arm64 使用 arm64 引擎', () => {
    expect(getEngineArch('darwin', 'arm64')).toBe('arm64');
  });
});

// 预检项必须覆盖目标平台的关键资源
describe('getTargetResourceChecks', () => {
  test('Windows 预检包含引擎、二进制与 CLI', () => {
    const target = resolveTarget(['--win', '--x64'], 'win32', 'x64');
    const checks = getTargetResourceChecks(target, path.resolve('.'));

    const labels = checks.map((item) => item.label);

    expect(
      checks.some((item) =>
        item.path.endsWith(path.join('assets', 'aria2', 'ca-bundle.crt')),
      ),
    ).toBe(true);
    expect(labels).toContain('Aria2 引擎');
    expect(labels).toContain('基础二进制');
    expect(labels).toContain('扩展二进制');
    expect(labels).toContain('CLI 资源');
    // info Filee 改为运行时按需下载，打包预检不再要求内置资源
    expect(labels).not.toContain('Filee 资源');
    expect(checks.find((item) => item.label === 'Aria2 引擎')?.path).toContain(
      path.join('assets', 'aria2', 'win32', 'x64', 'engine', 'aria2c.exe'),
    );
  });

  test('macOS 预检不要求 Windows Filee', () => {
    const target = resolveTarget(['--mac', '--arm64'], 'win32', 'x64');
    const checks = getTargetResourceChecks(target, path.resolve('.'));

    expect(checks.map((item) => item.label)).not.toContain('Filee 资源');
    expect(checks.find((item) => item.label === 'CLI 资源')?.path).toContain(
      path.join('resources', 'cli', 'posix'),
    );
  });
});
