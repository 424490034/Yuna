// info 语言工具函数测试
import {
  detectLanguageByRange,
  getLanguageLabel,
  getDetectedLabel,
  SOURCE_LANGUAGE_OPTIONS,
  TARGET_LANGUAGE_OPTIONS,
  UNKNOWN_LANG_CODE,
} from '../language';

describe('getLanguageLabel', () => {
  it('已知语言代码返回对应标签', () => {
    expect(getLanguageLabel('zh-cn')).toBe('中文（简体）');
    expect(getLanguageLabel('en-us')).toBe('English (US)');
    expect(getLanguageLabel('ja-jp')).toBe('日本語');
  });

  it('未知语言代码原样返回', () => {
    expect(getLanguageLabel('xx-xx')).toBe('xx-xx');
    expect(getLanguageLabel('')).toBe('');
  });
});

describe('getDetectedLabel', () => {
  it('已知语言返回标签', () => {
    expect(getDetectedLabel('zh-cn')).toBe('中文（简体）');
  });

  it('null 返回 null', () => {
    expect(getDetectedLabel(null)).toBeNull();
  });

  it('未知语言代码原样返回', () => {
    expect(getDetectedLabel('unknown')).toBe('unknown');
  });
});

describe('SOURCE_LANGUAGE_OPTIONS', () => {
  it('包含自动检测选项', () => {
    const auto = SOURCE_LANGUAGE_OPTIONS.find((o) => o.value === 'auto');
    expect(auto).toBeDefined();
    expect(auto?.label).toBe('自动检测');
  });

  it('包含常用语言', () => {
    const values = SOURCE_LANGUAGE_OPTIONS.map((o) => o.value);
    expect(values).toContain('zh-cn');
    expect(values).toContain('en-us');
    expect(values).toContain('ja-jp');
    expect(values).toContain('ko-kr');
  });
});

describe('TARGET_LANGUAGE_OPTIONS', () => {
  it('不含自动检测选项', () => {
    const auto = TARGET_LANGUAGE_OPTIONS.find((o) => o.value === 'auto');
    expect(auto).toBeUndefined();
  });

  it('数量比源语言选项少 1', () => {
    expect(TARGET_LANGUAGE_OPTIONS.length).toBe(SOURCE_LANGUAGE_OPTIONS.length - 1);
  });
});

describe('UNKNOWN_LANG_CODE', () => {
  it('值为 unknown', () => {
    expect(UNKNOWN_LANG_CODE).toBe('unknown');
  });
});

describe('detectLanguageByRange', () => {
  it('空文本返回 null', () => {
    expect(detectLanguageByRange('')).toBeNull();
  });

  it('短文本（<10字符）返回 null', () => {
    expect(detectLanguageByRange('Hello')).toBeNull();
  });

  it('中文文本检测为 zh-cn', () => {
    const result = detectLanguageByRange('这是一段中文文本，用于测试语言检测功能是否正常工作');
    expect(result).toBe('zh-cn');
  });

  it('英文文本检测为 en-us', () => {
    const result = detectLanguageByRange(
      'This is a long enough English text that should be detected as English by the range detector.',
    );
    expect(result).toBe('en-us');
  });

  it('日文文本检测为 ja-jp', () => {
    const result = detectLanguageByRange('これは日本語のテキストです。言語検出機能をテストします。');
    expect(result).toBe('ja-jp');
  });

  it('韩文文本检测为 ko-kr', () => {
    const result = detectLanguageByRange('이것은 한국어 텍스트입니다. 언어 감지 기능을 테스트합니다.');
    expect(result).toBe('ko-kr');
  });

  it('俄文文本检测为 ru-ru', () => {
    const result = detectLanguageByRange(
      'Это текст на русском языке. Проверка функции определения языка.',
    );
    expect(result).toBe('ru-ru');
  });

  it('阿拉伯文文本检测为 ar-sa', () => {
    const result = detectLanguageByRange('هذا نص باللغة العربية. اختبار وظيفة الكشف عن اللغة.');
    expect(result).toBe('ar-sa');
  });

  it('泰文文本检测为 th-th', () => {
    const result = detectLanguageByRange('นี่คือข้อความภาษาไทย ทดสอบฟังก์ชันตรวจจับภาษา');
    expect(result).toBe('th-th');
  });

  it('混合脚本但以日文为主时返回 ja-jp', () => {
    const result = detectLanguageByRange(
      'これは日本語の文章です。日本語の文字がたくさんあります。そしてまだ日本語が続きます。Some English words.',
    );
    expect(result).toBe('ja-jp');
  });
});