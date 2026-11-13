import type {
  BeforeCreatePluginEffects,
  BeforeCreatePluginRequest,
  DownloadPluginApi,
  DownloadPluginDefinition,
  DownloadPluginManifest,
} from '../types';

/** 默认模板 */
const DEFAULT_TEMPLATE = '{name}';

/** 文件名模板清单 */
export const filenameTemplateManifest: DownloadPluginManifest = {
  id: 'builtin.filename-template',
  name: '文件名模板',
  version: '1.0.0',
  description: '按 URL 或已有文件名套用模板，生成统一的下载文件名。',
  author: 'Yuna',
  builtin: true,
  enabled: true,
  hooks: ['beforeCreate'],
  permissions: ['log', 'i18n', 'metadata'],
  config: [
    {
      key: 'template',
      label: '文件名模板',
      description:
        '支持 {name} 主文件名、{ext} 扩展名、{host} 域名、{date} 日期（YYYYMMDD）。',
      type: 'string',
      defaultValue: DEFAULT_TEMPLATE,
      placeholder: '{name}',
    },
  ],
};

/**
 * 拆分文件名与扩展名
 * @param filename 文件名
 * @returns 主文件名与扩展名
 */
const splitFilename = (filename: string): { base: string; ext: string } => {
  const index = filename.lastIndexOf('.');
  if (index <= 0) {
    return { base: filename, ext: '' };
  }
  return {
    base: filename.slice(0, index),
    ext: filename.slice(index),
  };
};

/**
 * 从链接提取文件名
 * @param uri 下载链接
 * @returns 文件名
 */
const resolveUriFilename = (uri: string): string => {
  try {
    const parsed = new URL(uri);
    const segment = parsed.pathname.split('/').pop() ?? '';
    return decodeURIComponent(segment);
  } catch {
    return '';
  }
};

/**
 * 解析链接域名
 * @param uri 下载链接
 * @returns 域名
 */
const resolveUriHost = (uri: string): string => {
  try {
    return new URL(uri).host;
  } catch {
    return '';
  }
};

/**
 * 格式化日期
 * @param date 当前时间
 * @returns YYYYMMDD
 */
const formatDate = (date: Date): string => {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}${month}${day}`;
};

/**
 * 渲染模板
 * @param template 模板
 * @param values 变量
 * @returns 渲染结果
 */
const renderTemplate = (
  template: string,
  values: Record<string, string>,
): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = values[key];
    return value === undefined ? match : value;
  });

/**
 * 生成单个输出文件名
 * @param uri 下载链接
 * @param current 当前输出文件名
 * @param template 模板
 * @returns 新文件名
 */
const buildFilename = (
  uri: string,
  current: string | undefined,
  template: string,
): string => {
  const source = current?.trim() || resolveUriFilename(uri);
  const { base, ext } = splitFilename(source);
  const rendered = renderTemplate(template, {
    name: base || 'download',
    ext: ext.replace(/^\./, ''),
    host: resolveUriHost(uri),
    date: formatDate(new Date()),
  });
  const safeName = rendered
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  const finalBase = safeName || base || 'download';
  if (ext && !finalBase.toLowerCase().endsWith(ext.toLowerCase())) {
    return `${finalBase}${ext}`;
  }
  return finalBase;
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
  const template =
    typeof api.config.template === 'string' && api.config.template.trim()
      ? api.config.template
      : DEFAULT_TEMPLATE;
  if (template === '{name}') {
    return;
  }
  const outs = context.uris.map((uri, index) =>
    buildFilename(uri, context.outs?.[index], template),
  );
  const changed = outs.some((item, index) => item !== context.outs?.[index]);
  if (!changed) {
    return;
  }
  api.capabilities.log?.info(
    api.capabilities.i18n?.t('plugin.filenameTemplate.applied', {
      name: outs[0] ?? '',
    }) ?? '文件名模板已应用',
  );
  return { outs };
};

/** 文件名模板插件 */
export const filenameTemplatePlugin: DownloadPluginDefinition = {
  manifest: filenameTemplateManifest,
  beforeCreate,
};
