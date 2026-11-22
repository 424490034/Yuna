import {
  DEFAULT_DOWNLOAD_LOCALE,
  DOWNLOAD_LOCALES,
  listDownloadLocales,
  normalizeDownloadLocale,
  resolveLocaleLabel,
} from '../locales';
import type { DownloadLocaleDescriptor } from '../locales';

/** 语言清单中的中文描述 */
const zhDescriptor = DOWNLOAD_LOCALES.find(
  (item) => item.value === 'zh-CN',
) as DownloadLocaleDescriptor;

describe('download locales', () => {
  it('语言列表来自全局资源且包含默认语言', () => {
    const options = listDownloadLocales();
    expect(options).toBe(DOWNLOAD_LOCALES);
    expect(options.map((item) => item.value)).toContain(DEFAULT_DOWNLOAD_LOCALE);
    expect(options.length).toBeGreaterThanOrEqual(2);
    for (const option of options) {
      expect(option.labelKey.length).toBeGreaterThan(0);
      expect(option.nativeLabel.length).toBeGreaterThan(0);
    }
  });

  it('按前缀归一化系统语言', () => {
    expect(normalizeDownloadLocale('zh-Hans')).toBe('zh-CN');
    expect(normalizeDownloadLocale('en-US')).toBe('en');
    expect(normalizeDownloadLocale('fr-FR')).toBeNull();
    expect(normalizeDownloadLocale(undefined)).toBeNull();
  });

  it('翻译缺失时回退到原生语言名称', () => {
    expect(resolveLocaleLabel(zhDescriptor, (key) => key)).toBe('简体中文');
    expect(
      resolveLocaleLabel(
        { ...zhDescriptor, labelKey: 'Missing language label' },
        (key) => key,
      ),
    ).toBe('简体中文');
    expect(resolveLocaleLabel(zhDescriptor, () => '简体中文')).toBe(
      '简体中文',
    );
  });
});
