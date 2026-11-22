const {
  REQUIRED_RESOURCE_LAYOUT,
  getEffectiveExtraResources,
  normalizeResourcePath,
  validateExtraResources,
} = require('../package-resources.cjs');
const { ROOT, BUILD_CONFIG } = require('./helpers/packageResourceFixtures');

// 真实配置应覆盖 browser-relay、disasm、ide、daemon 与内置提示词
describe('打包资源清单', () => {
  test('清单包含关键资源与安装目标', () => {
    const targets = REQUIRED_RESOURCE_LAYOUT.map((item) => item.to);

    expect(targets).toEqual(
      expect.arrayContaining([
        'browser-relay/extension',
        'browser-relay/native-host',
        'disasm',
        'ide',
        'ide/node_modules',
        'daemon',
        'resources/builtin-prompts',
      ]),
    );
  });

  test('规范化路径统一分隔符并去除相对前缀', () => {
    expect(normalizeResourcePath('./resources/disasm/')).toBe('resources/disasm');
    expect(normalizeResourcePath('resources\\browser-relay\\extension')).toBe(
      'resources/browser-relay/extension',
    );
    expect(normalizeResourcePath('././daemon')).toBe('daemon');
  });
});

// 真实 package.json 的静态资源必须就位，构建产物在构建前允许跳过
describe('当前打包配置布局', () => {
  test('仓库静态资源全部就位且构建产物标记跳过', () => {
    const result = validateExtraResources({
      buildConfig: BUILD_CONFIG,
      platformId: 'win32',
      root: ROOT,
    });

    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.checked).toEqual(
      expect.arrayContaining([
        'browser-relay.extension',
        'browser-relay.native-host',
        'disasm.workers',
        'builtin-prompts',
      ]),
    );
    expect(result.skipped).toEqual(expect.arrayContaining(['ide.worker', 'ide.vendor', 'daemon']));
  });

  test('Windows、macOS、Linux 配置均可解析', () => {
    for (const platformId of ['win32', 'darwin', 'linux']) {
      const result = validateExtraResources({
        buildConfig: BUILD_CONFIG,
        platformId,
        root: ROOT,
      });

      expect(result.errors).toEqual([]);
    }
  });
});

// 平台级 extraResources 与公共条目同目标时按覆盖处理，避免重复拷贝
describe('getEffectiveExtraResources', () => {
  test('平台条目覆盖公共同目标条目', () => {
    const buildConfig = {
      extraResources: [{ from: 'dist-electron/daemon', to: 'daemon' }],
      mac: { extraResources: [{ from: 'dist-electron/daemon', to: 'daemon/' }] },
    };

    const entries = getEffectiveExtraResources(buildConfig, 'darwin');

    expect(entries).toHaveLength(1);
    expect(entries[0].scope).toBe('platform');
    expect(entries[0].to).toBe('daemon');
  });
});
