import { t } from '../../../i18n';
import { isDownloadInputTooLarge } from '../../../../../../../shared/lib/download-source-input';
import { MAX_DOWNLOAD_INPUT_LINES } from '../../../../../../../shared/schemas/download-source';
import type { InterpretResult, UrlInputInterpreter } from './types';

/** JSON 容器拒绝结果 */
const rejected = (): InterpretResult => ({
  rejected: true,
  userNotice: { kind: 'warn', message: t("Unrecognized JSON link list") },
});

/**
 * JSON 字符串或字符串数组解释器
 */
export const jsonInterpreter: UrlInputInterpreter = {
  id: 'builtin:json',
  name: 'JSON',
  priority: 20,
  tryInterpret(rawText: string): InterpretResult | null {
    const text = rawText.trim();
    if (!text.startsWith('"') && !text.startsWith('[')) {
      return null;
    }
    if (isDownloadInputTooLarge(rawText)) {
      return rejected();
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return rejected();
    }
    const urls = typeof parsed === 'string' ? [parsed] : parsed;
    if (
      !Array.isArray(urls) ||
      urls.length === 0 ||
      urls.length > MAX_DOWNLOAD_INPUT_LINES ||
      !urls.every((url) => typeof url === 'string' && !/[\r\n]/.test(url))
    ) {
      return rejected();
    }
    return {
      urls,
      userNotice: { kind: 'info', message: t("Parsed JSON link list") },
    };
  },
};
