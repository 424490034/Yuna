/**
 * 渲染进程扩展系统统一导出
 */
export type {
  RendererExtension,
  ChatExtension,
  ChatBeforeSendContext,
  ChatBeforeSendResult,
} from './types';
export { rendererExtensionRegistry } from './registry';
