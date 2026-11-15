import { filenameTemplatePlugin } from './filenameTemplate';
import { pageScraperPlugin } from './pageScraper';
import { taskNotifierPlugin } from './taskNotifier';
import { urlResolverPlugin } from './urlResolver';
import type { DownloadPluginDefinition } from '../types';

/** 内置插件列表 */
export const BUILTIN_DOWNLOAD_PLUGINS: DownloadPluginDefinition[] = [
  urlResolverPlugin,
  pageScraperPlugin,
  filenameTemplatePlugin,
  taskNotifierPlugin,
];

export {
  filenameTemplatePlugin,
  pageScraperPlugin,
  taskNotifierPlugin,
  urlResolverPlugin,
};
