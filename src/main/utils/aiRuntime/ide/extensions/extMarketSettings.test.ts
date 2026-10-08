import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../consts';
import { DEFAULT_MARKETPLACE_URL } from './extMarketClient';
import { getMarketplaceUrl, MARKETPLACE_URL_SETTING_PATH, setMarketplaceUrl } from './extMarketSettings';

/** 清空 IDE 设置快照，避免用例间相互污染 */
function resetSettings(): void {
  getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
}

/** 每个用例前后都清空，避免残留快照影响其他测试套件 */
beforeEach(resetSettings);
afterEach(resetSettings);

/** 直接读取设置快照（断言落盘路径用） */
function readSnapshot(): Record<string, unknown> | undefined {
  return getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
    | Record<string, unknown>
    | undefined;
}

describe('getMarketplaceUrl', () => {
  it('未配置时返回默认源', () => {
    expect(getMarketplaceUrl()).toBe(DEFAULT_MARKETPLACE_URL);
  });

  it('已配置合法源时返回该源（去掉尾部斜杠）', () => {
    setMarketplaceUrl('https://mirror.example.com/');
    expect(getMarketplaceUrl()).toBe('https://mirror.example.com');
  });

  it('存量非法值（非 https / 非字符串）回落默认源', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      editor: { extensions: { marketplaceUrl: 'http://insecure.example.com' } },
    });
    expect(getMarketplaceUrl()).toBe(DEFAULT_MARKETPLACE_URL);

    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      editor: { extensions: { marketplaceUrl: 42 } },
    });
    expect(getMarketplaceUrl()).toBe(DEFAULT_MARKETPLACE_URL);
  });

  it('中间层缺失或类型异常时不抛错', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, { editor: 'oops' });
    expect(getMarketplaceUrl()).toBe(DEFAULT_MARKETPLACE_URL);

    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, { editor: { extensions: null } });
    expect(getMarketplaceUrl()).toBe(DEFAULT_MARKETPLACE_URL);
  });
});

describe('setMarketplaceUrl', () => {
  it('写入合法源并返回归一化结果', () => {
    expect(setMarketplaceUrl('https://mirror.example.com/')).toBe('https://mirror.example.com');
    expect(getMarketplaceUrl()).toBe('https://mirror.example.com');
  });

  it('非法源回落默认并落盘默认值', () => {
    expect(setMarketplaceUrl('http://insecure.example.com')).toBe(DEFAULT_MARKETPLACE_URL);
    expect(getMarketplaceUrl()).toBe(DEFAULT_MARKETPLACE_URL);
  });

  it('空白输入回落默认', () => {
    expect(setMarketplaceUrl('   ')).toBe(DEFAULT_MARKETPLACE_URL);
    expect(getMarketplaceUrl()).toBe(DEFAULT_MARKETPLACE_URL);
  });

  it('落盘路径为 editor.extensions.marketplaceUrl，且不破坏同级设置', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      editor: { fontSize: 14, extensions: { activateOnStartup: true } },
      ui: { colorMode: 'dark' },
    });
    setMarketplaceUrl('https://mirror.example.com');

    const snapshot = readSnapshot();
    const editor = snapshot?.editor as Record<string, unknown> | undefined;
    const extensions = editor?.extensions as Record<string, unknown> | undefined;
    expect(extensions?.marketplaceUrl).toBe('https://mirror.example.com');
    expect(extensions?.activateOnStartup).toBe(true);
    expect(editor?.fontSize).toBe(14);
    expect((snapshot?.ui as Record<string, unknown> | undefined)?.colorMode).toBe('dark');
    expect(MARKETPLACE_URL_SETTING_PATH).toEqual(['editor', 'extensions', 'marketplaceUrl']);
  });
});
