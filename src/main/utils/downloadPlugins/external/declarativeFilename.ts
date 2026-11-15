import { resolveHost } from './ruleMatcher';

/** 默认文件名 */
const DEFAULT_FILENAME = 'download';

/** 拆分文件名与扩展名 */
const splitFilename = (filename: string): { base: string; ext: string } => {
  const index = filename.lastIndexOf('.');
  if (index <= 0) {
    return { base: filename, ext: '' };
  }
  return { base: filename.slice(0, index), ext: filename.slice(index + 1) };
};

/** 从链接提取文件名 */
const resolveUriFilename = (uri: string): string => {
  try {
    const segment = new URL(uri).pathname.split('/').pop() ?? '';
    return decodeURIComponent(segment);
  } catch {
    return '';
  }
};

/** 格式化日期 */
const formatDate = (date: Date): string => {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}${month}${day}`;
};

/** 渲染文件名模板 */
const renderTemplate = (
  template: string,
  values: Record<string, string>,
): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = values[key];
    return value === undefined ? match : value;
  });

/** 清理文件名 */
const sanitizeFilename = (value: string): string =>
  value
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 255);

/** 构建文件名 */
export const buildFilename = (
  uri: string,
  current: string | undefined,
  template: string,
): string => {
  const source = current?.trim() || resolveUriFilename(uri);
  const { base, ext } = splitFilename(source);
  const rendered = renderTemplate(template, {
    name: base || DEFAULT_FILENAME,
    ext,
    host: resolveHost(uri),
    date: formatDate(new Date()),
  });
  const finalBase = sanitizeFilename(rendered) || base || DEFAULT_FILENAME;
  if (ext && !finalBase.toLowerCase().endsWith(`.${ext.toLowerCase()}`)) {
    return `${finalBase}.${ext}`;
  }
  return finalBase;
};
