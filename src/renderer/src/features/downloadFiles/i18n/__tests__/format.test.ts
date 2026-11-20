import {
  PSEUDO_LOCALE,
  createTranslate,
  formatLocalizedBytes,
  formatLocalizedDate,
  formatLocalizedDateTime,
  formatLocalizedPlural,
  formatLocalizedRelativeTime,
  getMissingMessageKeys,
  normalizeLocale,
  resolveMessage,
} from '../index';
import { messagesEn } from '../messages.en';
import { messagesZhCN } from '../messages.zh-CN';

/** 固定测试时间 */
const SAMPLE_TIME = Date.UTC(2024, 5, 15, 12, 0, 0);

describe('downloadFiles i18n resources', () => {
  it('中英资源键一致且新增键同步', () => {
    expect(Object.keys(messagesEn).sort()).toEqual(
      Object.keys(messagesZhCN).sort(),
    );
    for (const key of [
      'Comment',
      'Private',
      'Info Hash',
      'Trackers',
      '{0} minute',
      '{0} hour',
    ]) {
      expect(messagesZhCN[key]).toBeTruthy();
      expect(key in messagesEn).toBe(true);
    }
    expect(getMissingMessageKeys('en')).toEqual([]);
    expect(getMissingMessageKeys(PSEUDO_LOCALE)).toEqual([]);
  });

  it('新增语言缺失资源时按英文、中文、键顺序回退', () => {
    expect(resolveMessage('en', 'Download')).toBe('Download');
    expect(resolveMessage('zh-CN', 'Download')).toBe('下载');
    expect(resolveMessage(PSEUDO_LOCALE, 'Download')).toBe('Download');
    expect(createTranslate('en')('Missing translation key')).toBe(
      'Missing translation key',
    );
    expect(createTranslate('zh-CN')('Missing translation key')).toBe(
      'Missing translation key',
    );
  });
});

describe('downloadFiles pseudo locale', () => {
  it('伪语言拉长文案并保留占位符', () => {
    const translate = createTranslate(PSEUDO_LOCALE);
    const pseudo = translate('Download');
    expect(pseudo.startsWith('[D')).toBe(true);
    expect(pseudo.endsWith(']')).toBe(true);
    expect(pseudo.length).toBeGreaterThanOrEqual(
      Math.ceil('Download'.length * 1.3),
    );
    expect(translate('Line {0}', { '0': 2 })).toContain('2');
  });

  it('可显式启用并归一化伪语言', () => {
    expect(normalizeLocale('en-XA')).toBe(PSEUDO_LOCALE);
    expect(normalizeLocale('EN-xa')).toBe(PSEUDO_LOCALE);
  });
});

describe('downloadFiles locale formats', () => {
  it('按语言本地化日期与时间', () => {
    const enDate = formatLocalizedDate(SAMPLE_TIME, 'en');
    const zhDate = formatLocalizedDate(SAMPLE_TIME, 'zh-CN');
    expect(enDate).toBe(
      new Intl.DateTimeFormat('en', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(SAMPLE_TIME)),
    );
    expect(zhDate).toBe(
      new Intl.DateTimeFormat('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(SAMPLE_TIME)),
    );
    const datetime = formatLocalizedDateTime(SAMPLE_TIME, {
      locale: PSEUDO_LOCALE,
    });
    expect(datetime.startsWith('[')).toBe(true);
  });

  it('按语言本地化字节单位', () => {
    expect(
      formatLocalizedBytes(1536, { locale: 'en', base: 1024, decimals: 1 }),
    ).toBe('1.5 KB');
    expect(
      formatLocalizedBytes(1536, { locale: 'zh-CN', base: 1024, decimals: 1 }),
    ).toBe('1.5 KB');
    const pseudoBytes = formatLocalizedBytes(1536, {
      locale: PSEUDO_LOCALE,
      base: 1024,
    });
    expect(pseudoBytes.startsWith('[1.5 KB')).toBe(true);
    expect(pseudoBytes.endsWith(']')).toBe(true);
  });

  it('按语言本地化相对时间', () => {
    const now = SAMPLE_TIME;
    const time = now - 3 * 60 * 1000;
    expect(formatLocalizedRelativeTime(time, now, 'en')).toBe('3 minutes ago');
    expect(formatLocalizedRelativeTime(time, now, 'zh-CN')).toContain('3');
    expect(formatLocalizedRelativeTime(time, now, 'zh-CN')).toContain('分');
    expect(
      formatLocalizedRelativeTime(time, now, PSEUDO_LOCALE).startsWith('['),
    ).toBe(true);
  });

  it('按语言选择单复数形态', () => {
    const forms = { one: '{0} hour', other: '{0} hours' };
    expect(formatLocalizedPlural({ locale: 'en', count: 1, forms })).toBe(
      '1 hour',
    );
    expect(formatLocalizedPlural({ locale: 'en', count: 2, forms })).toBe(
      '2 hours',
    );
    expect(formatLocalizedPlural({ locale: 'zh-CN', count: 1, forms })).toBe(
      '1 小时',
    );
    expect(formatLocalizedPlural({ locale: 'zh-CN', count: 2, forms })).toBe(
      '2 小时',
    );
    const pseudo = formatLocalizedPlural({
      locale: PSEUDO_LOCALE,
      count: 2,
      forms,
    });
    expect(pseudo.startsWith('[')).toBe(true);
    expect(pseudo).toContain('2');
  });
});
