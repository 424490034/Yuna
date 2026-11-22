import {
  APPEARANCE_MIGRATION_MARKER,
  DEFAULT_DOWNLOAD_APPEARANCE,
  buildAppearancePreferences,
  buildLegacyAppearanceUpdates,
  hasAppearanceMigrationMarker,
  markAppearanceMigrated,
  normalizeDateDisplay,
  normalizeThemeMode,
  readLegacyAppearance,
  resolveThemeScheme,
  type AppearanceStorage,
} from '../appearancePreferences';

/**
 * 构造内存存储
 * @param entries 初始键值
 * @returns 存储对象
 */
const createStorage = (
  entries: Record<string, string> = {},
): AppearanceStorage & { store: Record<string, string> } => {
  const store = { ...entries };
  return {
    store,
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
  };
};

describe('外观偏好默认值与归一化', () => {
  it('空配置返回默认外观偏好', () => {
    expect(buildAppearancePreferences({}, false)).toEqual(
      DEFAULT_DOWNLOAD_APPEARANCE,
    );
  });

  it('非法值与合法值均正确归一化', () => {
    expect(normalizeThemeMode('system')).toBe('auto');
    expect(normalizeThemeMode('dark')).toBe('dark');
    expect(normalizeDateDisplay('relative')).toBe('relative');
    expect(normalizeDateDisplay('unknown')).toBe('absolute');
    expect(
      buildAppearancePreferences(
        {
          theme: 'dark',
          'reduce-motion': 'true',
          'speed-effect': true,
          'byte-units': 'decimal',
          'date-display': 'relative',
          'accent-color': 'rose',
        },
        false,
      ),
    ).toEqual({
      theme: 'dark',
      resolvedTheme: 'dark',
      reduceMotion: true,
      speedEffect: true,
      byteUnits: 'decimal',
      dateDisplay: 'relative',
      accentColor: 'rose',
    });
  });
});

describe('系统主题回退', () => {
  it('自动主题跟随系统偏好', () => {
    expect(resolveThemeScheme('auto', true)).toBe('dark');
    expect(resolveThemeScheme('auto', false)).toBe('light');
  });

  it('显式主题忽略系统偏好', () => {
    expect(resolveThemeScheme('light', true)).toBe('light');
    expect(resolveThemeScheme('dark', false)).toBe('dark');
    expect(buildAppearancePreferences({ theme: 'auto' }, true).resolvedTheme).toBe(
      'dark',
    );
  });
});

describe('旧版本地设置迁移', () => {
  it('读取旧外观 JSON、语言与应用设置主题', () => {
    const storage = createStorage({
      'download-center-appearance': JSON.stringify({
        reduceMotion: true,
        speedEffect: true,
        byteUnits: 'decimal',
        dateDisplay: 'relative',
        accentColor: 'teal',
        theme: 'light',
      }),
      'download-center-language': 'en',
      setting: JSON.stringify({ person: { theme: 'dark' } }),
    });

    expect(readLegacyAppearance(storage)).toEqual({
      locale: 'en',
      theme: 'light',
      reduceMotion: true,
      speedEffect: true,
      byteUnits: 'decimal',
      dateDisplay: 'relative',
      accentColor: 'teal',
    });
  });

  it('缺少旧外观 JSON 时回退到应用设置主题与默认值', () => {
    const storage = createStorage({
      setting: JSON.stringify({ person: { theme: 'dark' } }),
    });

    expect(readLegacyAppearance(storage)).toEqual({ theme: 'dark' });
  });

  it('仅写入与当前配置不同的旧值', () => {
    const updates = buildLegacyAppearanceUpdates(
      {
        locale: 'zh-CN',
        theme: 'auto',
        'reduce-motion': false,
        'speed-effect': true,
        'byte-units': 'binary',
        'date-display': 'relative',
        'accent-color': 'blue',
      },
      {
        locale: 'en',
        theme: 'dark',
        reduceMotion: true,
        speedEffect: true,
        byteUnits: 'decimal',
        dateDisplay: 'relative',
        accentColor: 'blue',
      },
    );

    expect(updates).toEqual({
      locale: 'en',
      theme: 'dark',
      'reduce-motion': true,
      'byte-units': 'decimal',
    });
  });

  it('迁移标记可读写且只标记一次', () => {
    const storage = createStorage();
    expect(hasAppearanceMigrationMarker(storage)).toBe(false);
    markAppearanceMigrated(storage);
    expect(storage.store[APPEARANCE_MIGRATION_MARKER]).toBe('1');
    expect(hasAppearanceMigrationMarker(storage)).toBe(true);
  });
});
