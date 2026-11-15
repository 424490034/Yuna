import {
  CLIPBOARD_AUTOFILL_STORAGE_KEY,
  parseClipboardLinks,
  readClipboardAutofillSetting,
  writeClipboardAutofillSetting,
} from '../clipboard';

describe('parseClipboardLinks', () => {
  it('全部行有效时返回链接', () => {
    expect(
      parseClipboardLinks('https://a/f\nhttps://b/f.zip'),
    ).toEqual(['https://a/f', 'https://b/f.zip']);
  });

  it('存在无效行时不填充', () => {
    expect(parseClipboardLinks('https://a/f\nnot a link')).toBeNull();
  });

  it('空内容不填充', () => {
    expect(parseClipboardLinks('  \n ')).toBeNull();
  });
});

describe('剪贴板自动填充偏好', () => {
  afterEach(() => {
    window.localStorage.removeItem(CLIPBOARD_AUTOFILL_STORAGE_KEY);
  });

  it('默认开启', () => {
    window.localStorage.removeItem(CLIPBOARD_AUTOFILL_STORAGE_KEY);
    expect(readClipboardAutofillSetting()).toBe(true);
  });

  it('写入关闭后读取为关闭', () => {
    writeClipboardAutofillSetting(false);
    expect(readClipboardAutofillSetting()).toBe(false);
  });
});
