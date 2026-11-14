import type { DownloadPluginRuleMatch } from '../types';

/** 已编译匹配条件 */
export interface CompiledMatch {
  /** 原始条件 */
  match: DownloadPluginRuleMatch;
  /** 正则对象 */
  regex?: RegExp;
}

/** 已编译 URL 重写规则 */
export interface CompiledUrlRewriteRule {
  /** 规则标识 */
  id: string;
  /** 规则类型 */
  type: 'urlRewrite';
  /** 匹配条件 */
  match: CompiledMatch;
  /** 替换内容 */
  replacement: string;
}

/** 编译匹配条件 */
export const compileMatch = (
  match: DownloadPluginRuleMatch,
): CompiledMatch => ({
  match,
  regex: match.type === 'regex' ? new RegExp(match.value, 'i') : undefined,
});

/** 判断是否为 HTTP 链接 */
export const isHttpUri = (uri: string): boolean => /^https?:\/\//i.test(uri);

/** 判断是否为 FTP 链接 */
export const isFtpUri = (uri: string): boolean => /^ftp:\/\//i.test(uri);

/** 解析链接域名 */
export const resolveHost = (uri: string): string => {
  try {
    return new URL(uri).host.toLowerCase();
  } catch {
    return '';
  }
};

/** 判断匹配条件是否命中 */
export const matchUri = (
  uri: string,
  compiled: CompiledMatch,
): boolean => {
  const { match } = compiled;
  if (match.type === 'prefix') {
    return uri.toLowerCase().startsWith(match.value.toLowerCase());
  }
  if (match.type === 'host') {
    const host = resolveHost(uri);
    const target = match.value.toLowerCase();
    return Boolean(host) && (host === target || host.endsWith(`.${target}`));
  }
  return compiled.regex ? compiled.regex.test(uri) : false;
};

/** 应用 URL 重写规则 */
export const rewriteUri = (
  uri: string,
  rule: CompiledUrlRewriteRule,
): string => {
  if (rule.match.match.type === 'regex' && rule.match.regex) {
    return uri.replace(rule.match.regex, rule.replacement);
  }
  if (rule.match.match.type === 'prefix') {
    if (!matchUri(uri, rule.match)) {
      return uri;
    }
    return `${rule.replacement}${uri.slice(rule.match.match.value.length)}`;
  }
  if (!matchUri(uri, rule.match)) {
    return uri;
  }
  try {
    const parsed = new URL(uri);
    return `${rule.replacement}${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return uri;
  }
};
