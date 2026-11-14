import { t } from '../../../i18n';
import { isDownloadInputTooLarge } from '../../../../../../../shared/lib/download-source-input';
import { MAX_DOWNLOAD_INPUT_LINES } from '../../../../../../../shared/schemas/download-source';
import type { InterpretResult, UrlInputInterpreter } from './types';
import { tokenize } from './tokenize';

/** cURL 命令前缀 */
const CURL_LEAD = /^\s*curl(?:\.exe)?\s+/i;

/** 无值开关 */
const BOOLEAN_FLAGS = new Set([
  '-L',
  '--location',
  '-g',
  '--globoff',
  '-s',
  '--silent',
  '-S',
  '--show-error',
  '-sS',
  '-f',
  '--fail',
  '-O',
  '--remote-name',
]);

/** 带值开关 */
const VALUE_FLAGS = new Set([
  '-H',
  '--header',
  '-A',
  '--user-agent',
  '-e',
  '--referer',
  '-b',
  '--cookie',
  '-x',
  '--proxy',
  '-o',
  '--output',
  '-u',
  '--user',
  '-X',
  '--request',
  '--url',
]);

/** 简写开关对应的请求头名 */
const HEADER_FLAGS: Readonly<Record<string, string>> = {
  '-A': 'User-Agent',
  '--user-agent': 'User-Agent',
  '-e': 'Referer',
  '--referer': 'Referer',
  '-b': 'Cookie',
  '--cookie': 'Cookie',
  '-u': 'Authorization',
  '--user': 'Authorization',
};

/**
 * 构造拒绝结果
 * @returns 解释结果
 */
const rejected = (): InterpretResult => ({
  rejected: true,
  userNotice: { kind: 'warn', message: t("Unrecognized cURL command") },
});

/**
 * 判断地址是否包含未转义的 glob 字符
 * @param url 地址
 * @returns 是否包含
 */
const hasGlobCharacters = (url: string): boolean =>
  /[{}[\]]/.test(url.replace(/:\/\/\[[^\]]+\]/, '://host'));

/**
 * cURL 命令解释器
 */
export const curlInterpreter: UrlInputInterpreter = {
  id: 'builtin:curl',
  name: 'cURL',
  priority: 10,
  tryInterpret(rawText: string): InterpretResult | null {
    if (!CURL_LEAD.test(rawText)) {
      return null;
    }
    if (isDownloadInputTooLarge(rawText) || /^\s*curl\.exe/i.test(rawText)) {
      return rejected();
    }
    const tokens = tokenize(rawText.replace(CURL_LEAD, ''));
    if (!tokens || tokens.length === 0) {
      return rejected();
    }
    const urls: string[] = [];
    const headers: Record<string, string> = {};
    let proxy: string | undefined;
    let filename: string | undefined;
    let globoff = false;

    /** 写入请求头并校验重复与换行 */
    const addHeader = (name: string, value: string): boolean => {
      if (
        name === '' ||
        /[\r\n]/.test(name + value) ||
        Object.keys(headers).some(
          (key) => key.toLowerCase() === name.toLowerCase(),
        )
      ) {
        return false;
      }
      headers[name] = value;
      return true;
    };

    for (let index = 0; index < tokens.length; index += 1) {
      let flag = tokens[index];
      if (BOOLEAN_FLAGS.has(flag)) {
        if (flag === '-g' || flag === '--globoff') {
          globoff = true;
        }
        continue;
      }
      let inline: string | undefined;
      if (flag.startsWith('--') && flag.includes('=')) {
        const at = flag.indexOf('=');
        inline = flag.slice(at + 1);
        flag = flag.slice(0, at);
      }
      if (VALUE_FLAGS.has(flag)) {
        const value = inline ?? tokens[index + 1];
        if (inline === undefined) {
          index += 1;
        }
        if (!value) {
          return rejected();
        }
        if (flag === '--url') {
          urls.push(value);
        } else if (flag === '-X' || flag === '--request') {
          if (value.toUpperCase() !== 'GET') {
            return rejected();
          }
        } else if (flag === '-x' || flag === '--proxy') {
          if (proxy !== undefined) {
            return rejected();
          }
          proxy = value;
        } else if (flag === '-o' || flag === '--output') {
          if (filename !== undefined) {
            return rejected();
          }
          filename = value;
        } else if (flag === '-H' || flag === '--header') {
          const at = value.indexOf(':');
          if (
            at <= 0 ||
            !addHeader(value.slice(0, at).trim(), value.slice(at + 1).trim())
          ) {
            return rejected();
          }
        } else {
          const name = HEADER_FLAGS[flag];
          if (name === 'Cookie' && !value.includes('=')) {
            return rejected();
          }
          let headerValue = value;
          if (name === 'Authorization') {
            if (!value.includes(':')) {
              return rejected();
            }
            try {
              headerValue = `Basic ${btoa(value)}`;
            } catch {
              return rejected();
            }
          }
          if (!addHeader(name, headerValue)) {
            return rejected();
          }
        }
      } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(flag)) {
        urls.push(flag);
      } else {
        return rejected();
      }
    }

    if (
      urls.length === 0 ||
      urls.length > MAX_DOWNLOAD_INPUT_LINES ||
      (urls.length > 1 && filename !== undefined) ||
      (!globoff && urls.some(hasGlobCharacters))
    ) {
      return rejected();
    }
    return {
      urls,
      headers: Object.keys(headers).length > 0 ? headers : undefined,
      proxy,
      filename,
      userNotice: { kind: 'info', message: t("Parsed cURL command") },
    };
  },
};
