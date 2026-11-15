import { BUILTIN_DOWNLOAD_PLUGINS } from '../builtin';
import { createDownloadPluginRegistry } from '../registry';
import { createMemoryDownloadPluginStore } from './helpers/memoryStore';

/**
 * 创建测试注册表
 * @param store 内存存储
 * @returns 注册表
 */
const createRegistry = (
  store = createMemoryDownloadPluginStore(),
) =>
  createDownloadPluginRegistry({
    store,
    definitions: BUILTIN_DOWNLOAD_PLUGINS,
    now: () => 1700000000000,
  });

describe('download plugin registry', () => {
  it('注册全部内置插件并合并默认配置', () => {
    const registry = createRegistry();
    const list = registry.list();
    expect(list.map((item) => item.manifest.id)).toEqual([
      'builtin.url-resolver',
      'builtin.page-scraper',
      'builtin.filename-template',
      'builtin.task-notifier',
    ]);
    const resolver = registry.get('builtin.url-resolver');
    expect(resolver?.enabled).toBe(true);
    expect(resolver?.config.rules).toBe('');
    expect(resolver?.configFields.length).toBeGreaterThan(0);
  });

  it('启用停用会写入持久化存储并重新加载', () => {
    const store = createMemoryDownloadPluginStore();
    const registry = createRegistry(store);
    const updated = registry.setEnabled('builtin.url-resolver', false);
    expect(updated.enabled).toBe(false);
    expect(store.state.plugins['builtin.url-resolver'].enabled).toBe(false);

    const reloaded = createRegistry(store);
    expect(reloaded.get('builtin.url-resolver')?.enabled).toBe(false);
  });

  it('配置更新校验字段并持久化', () => {
    const store = createMemoryDownloadPluginStore();
    const registry = createRegistry(store);
    const updated = registry.updateConfig('builtin.url-resolver', {
      rules: 'github.com=https://mirror.example.com/github',
    });
    expect(updated.config.rules).toBe(
      'github.com=https://mirror.example.com/github',
    );
    expect(
      store.state.plugins['builtin.url-resolver'].config.rules,
    ).toContain('mirror.example.com');
    expect(() =>
      registry.updateConfig('builtin.url-resolver', { unknown: 'x' }),
    ).toThrow('未知配置项');
  });

  it('追加日志使用递增序号并限制返回数量', () => {
    const registry = createRegistry();
    registry.appendLog('builtin.url-resolver', 'info', '第一条');
    registry.appendLog('builtin.url-resolver', 'warn', '第二条');
    const logs = registry.getLogs('builtin.url-resolver', 1);
    expect(logs).toHaveLength(1);
    expect(logs[0].message).toBe('第二条');
    expect(logs[0].level).toBe('warn');
    expect(logs[0].id).toBeGreaterThan(0);
  });

  it('按钩子读取启用的插件', () => {
    const registry = createRegistry();
    registry.setEnabled('builtin.task-notifier', false);
    const terminal = registry.getEnabled('afterComplete');
    expect(terminal).toHaveLength(0);
    const before = registry.getEnabled('beforeCreate');
    expect(before.map((item) => item.manifest.id)).toEqual([
      'builtin.filename-template',
      'builtin.page-scraper',
      'builtin.url-resolver',
    ]);
  });
});
