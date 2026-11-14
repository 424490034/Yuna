import {
  type DownloadSourceAnalysis,
  MAX_DOWNLOAD_URL_BYTES,
  type SourceCorrection,
  type SourceProtocol,
  type SourceReason,
} from '../schemas/download-source';
import { parseMagnetIdentity } from '../schemas/magnet-input';

/** 默认协议白名单 */
const DEFAULT_PROTOCOLS: readonly SourceProtocol[] = [
  'http',
  'https',
  'ftp',
  'magnet',
];

/** 需要转义的字符 */
const UNSAFE_CHARACTER = /[ <>"`{}|^]/;

/** 需要转义的字符（全局替换） */
const UNSAFE_CHARACTER_GLOBAL = /[ <>"`{}|^]/g;

/**
 * 构造失败结果
 * @param reason 原因
 * @param start 起始下标
 * @param end 结束下标
 * @param corrections 可修正建议
 * @returns 分析结果
 */
const failure = (
  reason: SourceReason,
  start: number,
  end: number,
  corrections: SourceCorrection[] = [],
): DownloadSourceAnalysis => {
  const diagnostic = { reason, start, end };
  return corrections.length > 0
    ? { status: 'needsCorrection', diagnostic, corrections }
    : { status: 'rejected', diagnostic };
};

/**
 * 计算字符串字节长度
 * @param value 字符串
 * @returns 字节长度
 */
const byteLength = (value: string): number =>
  new TextEncoder().encode(value).length;

/**
 * 转义非 ASCII 字符
 * @param part 路径或查询串
 * @returns 转义后的文本
 */
const encodeUnicode = (part: string): string =>
  part.replace(/[^\x20-\x7e]/gu, (char) => encodeURIComponent(char));

/**
 * 分析单个下载源
 * 仅做语法与规范检查，不访问网络
 * @param raw 原始链接
 * @param protocols 协议白名单
 * @returns 分析结果
 */
export const analyzeDownloadSource = (
  raw: string,
  protocols: readonly SourceProtocol[] = DEFAULT_PROTOCOLS,
): DownloadSourceAnalysis => {
  // 长度上限
  if (
    raw.length > MAX_DOWNLOAD_URL_BYTES ||
    byteLength(raw) > MAX_DOWNLOAD_URL_BYTES
  ) {
    return failure('urlTooLong', 0, raw.length);
  }
  // 控制字符与无效 Unicode
  for (let index = 0; index < raw.length; index += 1) {
    const code = raw.charCodeAt(index);
    if (code <= 31 || code === 127) {
      return failure('controlCharacter', index, index + 1);
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = raw.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return failure('invalidUnicode', index, index + 1);
      }
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return failure('invalidUnicode', index, index + 1);
    }
  }
  // 协议白名单
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(raw);
  if (!scheme) {
    return failure('missingScheme', 0, raw.length);
  }
  const protocol = scheme[1].toLowerCase() as SourceProtocol;
  if (!protocols.includes(protocol)) {
    return failure('unsupportedProtocol', 0, scheme[1].length);
  }
  // 非法百分号
  const badPercent = /%(?![0-9a-f]{2})/i.exec(raw);
  if (badPercent) {
    return failure('invalidPercentEncoding', badPercent.index, badPercent.index + 1, [
      {
        action: 'encodeLiteralCharacters',
        url: raw.replace(/%(?![0-9a-f]{2})/gi, '%25'),
      },
    ]);
  }
  // 磁力链接
  if (protocol === 'magnet') {
    if (!/^magnet:\?/i.test(raw)) {
      return failure('invalidMagnet', 0, raw.length);
    }
    const identity = parseMagnetIdentity(raw);
    if (!identity || identity.kind === 'v2') {
      return failure('invalidMagnet', 0, raw.length);
    }
    const uri = `magnet:${raw.slice(scheme[0].length)}`;
    return {
      status: 'accepted',
      protocol,
      sourceUrl: uri,
      requestUrl: uri,
      host: '',
    };
  }
  // 查询串中的反斜杠是数据，路径与主机段中的反斜杠会改变目标
  const queryStart = raw.search(/[?#]/);
  const structuralEnd = queryStart < 0 ? raw.length : queryStart;
  const backslash = raw.slice(0, structuralEnd).indexOf('\\');
  if (backslash >= 0) {
    const prefix = raw.slice(0, structuralEnd);
    const suffix = raw.slice(structuralEnd);
    const pathStart = raw.indexOf('/', scheme[0].length + 2);
    const corrections: SourceCorrection[] = [
      {
        action: 'usePathSeparators',
        url: prefix.replaceAll('\\', '/') + suffix,
      },
    ];
    if (
      raw.startsWith('//', scheme[0].length) &&
      pathStart >= 0 &&
      backslash >= pathStart
    ) {
      corrections.push({
        action: 'encodeLiteralCharacters',
        url: prefix.replaceAll('\\', '%5C') + suffix,
      });
    }
    return failure('ambiguousBackslash', backslash, backslash + 1, corrections);
  }
  // 标准解析
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    const authority = raw.slice(scheme[0].length + 2).split(/[/?#]/)[0];
    return failure(
      /:\d*[^\d\]]*$/.test(authority) || /:\d+$/.test(authority)
        ? 'invalidPort'
        : 'invalidHost',
      scheme[0].length,
      structuralEnd,
    );
  }
  const parts =
    /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(raw);
  if (!parts || !parsed.hostname) {
    return failure('ambiguousStructure', scheme[0].length, structuralEnd, [
      { action: 'useCanonicalUrl', url: parsed.href },
    ]);
  }
  const [, authority, path, query = '', fragment = ''] = parts;
  // 空查询标记在 Fetch 与 aria2 中语义不同，要求先归一
  if (query === '?') {
    const at = raw.indexOf('?');
    return failure('ambiguousStructure', at, at + 1, [
      { action: 'useCanonicalUrl', url: raw.replace(/\?(?=#|$)/, '') },
    ]);
  }
  // URL 内凭据不允许
  if (authority.includes('@')) {
    return failure(
      'credentialsInUrl',
      scheme[0].length + 2,
      scheme[0].length + 2 + authority.length,
    );
  }
  // 未转义的特殊字符
  const unsafe = raw.search(UNSAFE_CHARACTER);
  if (unsafe >= 0) {
    return failure('unescapedCharacter', unsafe, unsafe + 1, [
      {
        action: 'encodeLiteralCharacters',
        url: raw.replace(UNSAFE_CHARACTER_GLOBAL, (char) =>
          encodeURIComponent(char),
        ),
      },
    ]);
  }
  // 归一化请求路径与查询串
  const requestPath = encodeUnicode(path || '/');
  const requestQuery = encodeUnicode(query);
  const rawHost = authority.startsWith('[')
    ? authority.slice(0, authority.indexOf(']') + 1)
    : authority.split(':')[0];
  const hostRewritten =
    !rawHost.startsWith('[') &&
    /^[\x20-\x7e]+$/.test(rawHost) &&
    rawHost.toLowerCase() !== parsed.hostname;
  if (
    hostRewritten ||
    requestPath !== parsed.pathname ||
    (requestQuery !== '' && requestQuery !== '?' && requestQuery !== parsed.search)
  ) {
    return failure('ambiguousStructure', scheme[0].length + 2, structuralEnd, [
      { action: 'useCanonicalUrl', url: parsed.href },
    ]);
  }
  const requestUrl = `${protocol}://${parsed.host}${requestPath}${requestQuery}`;
  const sourceUrl = requestUrl + encodeUnicode(fragment);
  // 归一化后仍需满足长度上限
  if (sourceUrl.length > MAX_DOWNLOAD_URL_BYTES) {
    return failure('urlTooLong', 0, raw.length);
  }
  return {
    status: 'accepted',
    protocol,
    requestUrl,
    sourceUrl,
    host: parsed.host,
  };
};
