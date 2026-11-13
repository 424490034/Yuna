import { filenameTemplatePlugin } from './filenameTemplate';
import { taskNotifierPlugin } from './taskNotifier';
import { urlResolverPlugin } from './urlResolver';
import type { DownloadPluginDefinition } from '../types';

/** 内置插件列表 */
export const BUILTIN_DOWNLOAD_PLUGINS: DownloadPluginDefinition[] = [
  urlResolverPlugin,
  filenameTemplatePlugin,
  taskNotifierPlugin,
];

export {
  filenameTemplatePlugin,
  taskNotifierPlugin,
  urlResolverPlugin,
};
