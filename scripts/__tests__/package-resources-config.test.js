const { validateExtraResources } = require('../package-resources.cjs');
const { ROOT, BUILD_CONFIG, findError } = require('./helpers/packageResourceFixtures');

// 缺失、重复与路径穿越必须明确失败
describe('非法打包配置', () => {
  test('缺少必需 extraResources 条目时失败', () => {
    const buildConfig = {
      extraResources: BUILD_CONFIG.extraResources.filter(
        (entry) => String(entry.to) !== 'disasm/',
      ),
    };

    const result = validateExtraResources({ buildConfig, platformId: 'win32', root: ROOT });

    expect(result.ok).toBe(false);
    expect(findError(result, 'missing-entry', 'disasm.workers')).toBeDefined();
    expect(findError(result, 'missing-entry', 'disasm.workers').message).toContain('disasm');
  });

  test('同作用域内重复安装目标时失败', () => {
    const buildConfig = {
      extraResources: [
        ...BUILD_CONFIG.extraResources,
        { from: 'resources/disasm/', to: 'disasm' },
      ],
    };

    const result = validateExtraResources({ buildConfig, platformId: 'win32', root: ROOT });

    expect(result.ok).toBe(false);
    expect(findError(result, 'duplicate-target', 'disasm.workers')).toBeDefined();
  });

  test('安装目标路径穿越时失败', () => {
    const buildConfig = {
      extraResources: [
        ...BUILD_CONFIG.extraResources,
        { from: 'resources/disasm', to: '../outside' },
      ],
    };

    const result = validateExtraResources({ buildConfig, platformId: 'win32', root: ROOT });

    expect(result.ok).toBe(false);
    expect(findError(result, 'unsafe-path')).toBeDefined();
    expect(findError(result, 'unsafe-path').message).toContain('../outside');
  });

  test('绝对路径源目录时失败', () => {
    const buildConfig = {
      extraResources: [
        ...BUILD_CONFIG.extraResources,
        { from: 'C:\\Windows\\System32', to: 'bin' },
      ],
    };

    const result = validateExtraResources({ buildConfig, platformId: 'win32', root: ROOT });

    expect(result.ok).toBe(false);
    expect(findError(result, 'unsafe-path')).toBeDefined();
  });

  test('清单自身重复安装目标时失败', () => {
    const manifest = [
      { id: 'demo-a', from: 'resources/demo', to: 'demo', sourceKind: 'static', requiredFiles: [] },
      { id: 'demo-b', from: 'resources/other', to: 'demo', sourceKind: 'static', requiredFiles: [] },
    ];
    const buildConfig = {
      extraResources: [{ from: 'resources/demo', to: 'demo' }],
    };

    const result = validateExtraResources({
      buildConfig,
      platformId: 'win32',
      root: ROOT,
      manifest,
    });

    expect(result.ok).toBe(false);
    expect(findError(result, 'duplicate-manifest', 'demo-b')).toBeDefined();
  });
});
