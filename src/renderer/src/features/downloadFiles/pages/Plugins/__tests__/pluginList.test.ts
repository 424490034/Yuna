import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadPluginDiagnosticsItem } from '../../../../../../../main/utils/downloadPlugins/external';
import {
  applyPluginOrder,
  matchesPluginSearch,
  resolveUnavailablePlugins,
  sortMarketplaceItems,
  sortPluginDescriptors,
} from '../utils/pluginList';

/** 创建插件描述 */
const createPlugin = (
  id: string,
  name: string,
  builtin: boolean,
): DownloadPluginDescriptor => ({
  manifest: {
    id,
    name,
    version: '1.0.0',
    description: `${name} description`,
    author: 'Yuna',
    builtin,
    enabled: true,
    hooks: [],
    permissions: [],
    config: [],
  },
  enabled: true,
  config: {},
  configFields: [],
  logs: [],
});

/** 创建诊断条目 */
const createDiagnostics = (
  id: string,
  name: string,
  builtin: boolean,
  loadError?: string,
): DownloadPluginDiagnosticsItem => ({
  id,
  name,
  version: '1.0.0',
  builtin,
  enabled: false,
  sourceType: builtin ? 'builtin' : 'directory',
  manifestErrors: [],
  loadError,
  contributions: [],
  ruleCount: 0,
  recentLogs: [],
});

describe('插件列表工具', () => {
  it('按名称、标识、描述与标签匹配搜索词', () => {
    const fields = {
      id: 'demo.plugin',
      name: '演示插件',
      description: '批量重命名',
      tags: ['Utility'],
    };
    expect(matchesPluginSearch('', fields)).toBe(true);
    expect(matchesPluginSearch('demo', fields)).toBe(true);
    expect(matchesPluginSearch('重命名', fields)).toBe(true);
    expect(matchesPluginSearch('utility', fields)).toBe(true);
    expect(matchesPluginSearch('missing', fields)).toBe(false);
  });

  it('内置插件优先，其次按名称与标识排序', () => {
    const sorted = sortPluginDescriptors([
      createPlugin('ext.beta', 'Beta', false),
      createPlugin('builtin.zeta', 'Zeta', true),
      createPlugin('builtin.alpha', 'Alpha', true),
    ]);
    expect(sorted.map((plugin) => plugin.manifest.id)).toEqual([
      'builtin.alpha',
      'builtin.zeta',
      'ext.beta',
    ]);
  });

  it('按持久化顺序排列插件并在缺省时回退默认排序', () => {
    const plugins = [
      createPlugin('ext.beta', 'Beta', false),
      createPlugin('builtin.zeta', 'Zeta', true),
      createPlugin('builtin.alpha', 'Alpha', true),
    ];
    expect(
      applyPluginOrder(plugins, [
        'ext.beta',
        'builtin.zeta',
        'builtin.alpha',
      ]).map((plugin) => plugin.manifest.id),
    ).toEqual(['ext.beta', 'builtin.zeta', 'builtin.alpha']);
    expect(
      applyPluginOrder(plugins, ['builtin.zeta', 'missing']).map(
        (plugin) => plugin.manifest.id,
      ),
    ).toEqual(['builtin.zeta', 'builtin.alpha', 'ext.beta']);
    expect(applyPluginOrder(plugins, undefined).map((plugin) => plugin.manifest.id))
      .toEqual(['builtin.alpha', 'builtin.zeta', 'ext.beta']);
  });

  it('市场条目按名称与标识稳定排序', () => {
    const sorted = sortMarketplaceItems([
      { id: 'b', name: 'Beta' },
      { id: 'a', name: 'Alpha' },
    ]);
    expect(sorted.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('解析加载失败或未注册的插件', () => {
    const installed = [createPlugin('demo.plugin', 'Demo', false)];
    const unavailable = resolveUnavailablePlugins(installed, [
      createDiagnostics('demo.plugin', 'Demo', false),
      createDiagnostics('broken.plugin', 'Broken', false, '加载失败'),
      createDiagnostics('builtin.missing', 'Missing', true),
    ]);
    expect(unavailable.map((item) => item.id)).toEqual([
      'builtin.missing',
      'broken.plugin',
    ]);
    expect(unavailable[1].error).toBe('加载失败');
  });
});
