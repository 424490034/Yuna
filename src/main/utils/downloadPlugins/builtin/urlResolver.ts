import type {
  BeforeCreatePluginEffects,
  BeforeCreatePluginRequest,
  DownloadPluginApi,
  DownloadPluginDefinition,
  DownloadPluginManifest,
} from '../types';

/** URL 解析清单 */
export const urlResolverManifest: DownloadPluginManifest = {
  id: 'builtin.url-resolver',
  name: 'URL 解析与镜像替换',
  version: '1.0.0',
  description:
    '按前缀或域名规则把原始链接替换为镜像地址，用于加速或绕过受限源站。',
  author: 'Yuna',
  builtin: true,
  enabled: true,
  hooks: ['beforeCreate'],
  permissions: ['log', 'i18n'],
  config: [
    {
      key: 'rules',
      label: '镜像规则',
      description:
        '每行一条，格式为“原始地址或域名=镜像地址”，例如 github.com=https://mirror.example.com/github。',
      type: 'text',
      defaultValue: '',
      placeholder: 'github.com=https://mirror.example.com/github',
    },
  ],
};

/** 镜像规则 */
interface MirrorRule {
  /** 原始匹配文本 */
  from: string;
  /** 镜像地址 */
  to: string;
  /** 是否为完整 URL 前缀 */
  prefix: boolean;
}

/**
 * 判断是否为 HTTP 链接
 * @param uri 链接
 * @returns 是否为 HTTP 链接
 */
const isHttpUri = (uri: string): boolean => /^https?:\/\//i.test(uri);

/**
 * 解析镜像规则文本
 * @param raw 规则文本
 * @returns 合法规则列表
 */
const parseRules = (raw: string): MirrorRule[] => {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .flatMap((line) => {
      const index = line.indexOf('=');
      if (index <= 0) {
        return [];
      }
      const from = line.slice(0, index).trim();
      const to = line.slice(index + 1).trim();
      if (!from || !/^https?:\/\//i.test(to)) {
        return [];
      }
      return [
        {
          from,
          to: to.replace(/\/+$/, ''),
          prefix: /^https?:\/\//i.test(from),
        },
      ];
    });
};

/**
 * 解析主机名
 * @param uri 链接
 * @returns 主机名
 */
const resolveHost = (uri: string): string => {
  try {
    return new URL(uri).host.toLowerCase();
  } catch {
    return '';
  }
};

/**
 * 应用单条规则
 * @param uri 原始链接
 * @param rule 镜像规则
 * @returns 替换后的链接
 */
const applyRule = (uri: string, rule: MirrorRule): string => {
  if (rule.prefix) {
    return uri.toLowerCase().startsWith(rule.from.toLowerCase())
      ? `${rule.to}${uri.slice(rule.from.length)}`
      : uri;
  }
  const host = resolveHost(uri);
  const target = rule.from.toLowerCase();
  if (!host || (host !== target && !host.endsWith(`.${target}`))) {
    return uri;
  }
  try {
    const parsed = new URL(uri);
    return `${rule.to}${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return uri;
  }
};

/**
 * 创建任务前钩子
 * @param context 请求上下文
 * @param api 插件接口
 * @returns 变更效果
 */
const beforeCreate = (
  context: BeforeCreatePluginRequest,
  api: DownloadPluginApi,
): BeforeCreatePluginEffects | void => {
  if (context.taskType !== 'uri' || context.uris.length === 0) {
    return;
  }
  const rawRules = typeof api.config.rules === 'string' ? api.config.rules : '';
  const rules = parseRules(rawRules);
  if (rules.length === 0) {
    return;
  }
  let changed = false;
  const uris = context.uris.map((uri) => {
    if (!isHttpUri(uri)) {
      return uri;
    }
    const next = rules.reduce(
      (current, rule) => applyRule(current, rule),
      uri,
    );
    if (next !== uri) {
      changed = true;
      api.capabilities.log?.info(
        api.capabilities.i18n?.t('plugin.urlResolver.applied', { url: next }) ??
          `链接已替换为镜像：${next}`,
      );
    }
    return next;
  });
  return changed ? { uris } : undefined;
};

/** URL 解析插件 */
export const urlResolverPlugin: DownloadPluginDefinition = {
  manifest: urlResolverManifest,
  beforeCreate,
};
