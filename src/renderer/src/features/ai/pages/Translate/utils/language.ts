// info 语言工具函数

// info 未知语言代码
export const UNKNOWN_LANG_CODE = 'unknown';

// info 源语言选项（含自动检测）
export const SOURCE_LANGUAGE_OPTIONS = [
  { label: '自动检测', value: 'auto' },
  { label: '中文（简体）', value: 'zh-cn' },
  { label: '中文（繁體）', value: 'zh-tw' },
  { label: 'English (US)', value: 'en-us' },
  { label: 'English (UK)', value: 'en-gb' },
  { label: '日本語', value: 'ja-jp' },
  { label: '한국어', value: 'ko-kr' },
  { label: 'Русский', value: 'ru-ru' },
  { label: 'Français', value: 'fr-fr' },
  { label: 'Deutsch', value: 'de-de' },
  { label: 'Español', value: 'es-es' },
  { label: 'Italiano', value: 'it-it' },
  { label: 'Português', value: 'pt-pt' },
  { label: 'العربية', value: 'ar-sa' },
  { label: 'ภาษาไทย', value: 'th-th' },
  { label: 'Tiếng Việt', value: 'vi-vn' },
];

// info 目标语言选项（不含自动检测）
export const TARGET_LANGUAGE_OPTIONS = SOURCE_LANGUAGE_OPTIONS.filter(
  (option) => option.value !== 'auto',
);

// info 根据语言代码获取显示标签
export function getLanguageLabel(langCode: string): string {
  const option = TARGET_LANGUAGE_OPTIONS.find((o) => o.value === langCode);
  return option?.label ?? langCode;
}

// info 获取语言显示名称（带检测结果）
export function getDetectedLabel(detectedLanguage: string | null): string | null {
  if (!detectedLanguage) return null;
  const option = TARGET_LANGUAGE_OPTIONS.find((o) => o.value === detectedLanguage);
  return option?.label ?? detectedLanguage;
}

// info 简单的字符范围语言检测（离线快速检测，用于 franc-min 不可用时的回退）
// info 基于 Unicode 字符范围判断常见语言
export function detectLanguageByRange(text: string): string | null {
  if (!text || text.length < 10) return null;

  let cjkCount = 0;
  let latinCount = 0;
  let cyrillicCount = 0;
  let arabicCount = 0;
  let thaiCount = 0;
  let koreanCount = 0;
  let japaneseCount = 0;
  const total = Math.min(text.length, 200);

  for (let i = 0; i < total; i++) {
    const code = text.charCodeAt(i);
    // info 中日韩统一表意文字
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf)
    ) {
      cjkCount++;
    }
    // info 日文假名
    if (
      (code >= 0x3040 && code <= 0x309f) || // 平假名
      (code >= 0x30a0 && code <= 0x30ff)    // 片假名
    ) {
      japaneseCount++;
    }
    // info 韩文
    if (code >= 0xac00 && code <= 0xd7af) {
      koreanCount++;
    }
    // info 拉丁字母
    if (
      (code >= 0x0041 && code <= 0x005a) ||
      (code >= 0x0061 && code <= 0x007a) ||
      (code >= 0x00c0 && code <= 0x024f)
    ) {
      latinCount++;
    }
    // info 西里尔字母
    if (code >= 0x0400 && code <= 0x04ff) {
      cyrillicCount++;
    }
    // info 阿拉伯字母
    if (code >= 0x0600 && code <= 0x06ff) {
      arabicCount++;
    }
    // info 泰文
    if (code >= 0x0e00 && code <= 0x0e7f) {
      thaiCount++;
    }
  }

  const threshold = total * 0.3;

  // info 优先判断混合脚本
  if (japaneseCount > threshold) return 'ja-jp';
  if (koreanCount > threshold) return 'ko-kr';
  if (cjkCount > threshold) return 'zh-cn';
  if (cyrillicCount > threshold) return 'ru-ru';
  if (arabicCount > threshold) return 'ar-sa';
  if (thaiCount > threshold) return 'th-th';
  if (latinCount > threshold) return 'en-us';

  return null;
}