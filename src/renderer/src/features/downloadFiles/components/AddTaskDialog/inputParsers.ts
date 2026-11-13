import { localized, t } from '../../i18n';
import { analyzeDownloadInput } from '../../../../../../shared/lib/download-source-input';
import {
  infoHashToMagnetUri,
  parseMagnetIdentity,
} from '../../../../../../shared/schemas/magnet-input';
import { curlInterpreter } from './interpreters/curl';
import { jsonInterpreter } from './interpreters/json';
import type {
  InterpretResult,
  UrlInputInterpreter,
} from './interpreters/types';

export type {
  InterpretNotice,
  InterpretResult,
  UrlInputInterpreter,
} from './interpreters/types';

/**
 * 多行 URL 解释器
 */
export const multilineUrlInterpreter: UrlInputInterpreter = localized({
  id: 'builtin:multiline-url',
  name: "Multiple links",
  priority: 1000,
  tryInterpret(rawText: string): InterpretResult | null {
    const urls = analyzeDownloadInput(rawText)
      .filter((line) => line.valid)
      .map((line) => line.url);
    return urls.length > 0 ? { urls } : null;
  },
});

/**
 * 磁力链接与裸 infoHash 解释器
 */
export const magnetLineInterpreter: UrlInputInterpreter = localized({
  id: 'builtin:magnet-line',
  name: "Magnet link",
  priority: 100,
  tryInterpret(rawText: string): InterpretResult | null {
    const trimmed = rawText.trim();
    if (trimmed.includes('\n')) {
      return null;
    }
    const hashUri = infoHashToMagnetUri(trimmed);
    if (hashUri) {
      return {
        urls: [hashUri],
        userNotice: { kind: 'info', message: t("infoHash detected") },
      };
    }
    if (!/^magnet:\?/i.test(trimmed)) {
      return null;
    }
    const identity = parseMagnetIdentity(trimmed);
    if (!identity) {
      return {
        rejected: true,
        userNotice: { kind: 'warn', message: t("Invalid magnet link format") },
      };
    }
    if (identity.kind === 'v2') {
      return {
        rejected: true,
        userNotice: { kind: 'warn', message: t("Magnet links containing only v2 are not supported yet") },
      };
    }
    return {
      urls: [trimmed],
      userNotice: { kind: 'info', message: t("Magnet link detected") },
    };
  },
});

/** 内置解释器列表 */
export const builtinInterpreters: UrlInputInterpreter[] = [
  curlInterpreter,
  jsonInterpreter,
  magnetLineInterpreter,
  multilineUrlInterpreter,
].sort((left, right) => left.priority - right.priority);

/**
 * 仅解释容器型输入（cURL 与 JSON）
 * @param rawText 原始输入
 * @returns 解释结果，非容器输入返回 null
 */
export const interpretContainer = (
  rawText: string,
): InterpretResult | null => {
  for (const interpreter of [curlInterpreter, jsonInterpreter]) {
    const result = interpreter.tryInterpret(rawText);
    if (result) {
      return result;
    }
  }
  return null;
};

/**
 * 依次尝试全部解释器
 * @param rawText 原始输入
 * @returns 首个命中的解释结果
 */
export const interpretTaskInput = (
  rawText: string,
): InterpretResult | null => {
  for (const interpreter of builtinInterpreters) {
    const result = interpreter.tryInterpret(rawText);
    if (result) {
      return result;
    }
  }
  return null;
};
