import { setCurrentLocale } from '../../i18n';
import { formatTaskTime } from '../../pages/Downloads/utils';
import { getDateDisplayMode, setDateDisplayMode } from '../dateDisplay';

describe('date display preference', () => {
  beforeEach(() => {
    setCurrentLocale('en');
    setDateDisplayMode('absolute');
  });

  afterEach(() => {
    setDateDisplayMode('absolute');
  });

  it('默认输出绝对日期时间', () => {
    const time = Date.now();
    expect(getDateDisplayMode()).toBe('absolute');
    expect(formatTaskTime(time)).not.toBe('Just now');
  });

  it('相对模式输出相对时间', () => {
    const time = Date.now();
    setDateDisplayMode('relative');
    expect(formatTaskTime(time)).toBe('Just now');
  });

  it('零时间戳保持占位符', () => {
    expect(formatTaskTime(0)).toBe('—');
  });
});
