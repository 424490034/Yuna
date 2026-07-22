// info 文件处理器前端 API hooks
// info 使用 useRequest 与 nodeServer 通信

import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../consts/request';

/** 设置默认处理器（手动触发） */
export const useFileProcessorSetDefault = () =>
  useRequest<object, { feature: string; processorId: string }>(
    { url: NodeIPCServerUrl.FileProcessorSetDefault, method: 'post' },
    { manual: true },
  );

/** 更新处理器配置（手动触发） */
export const useFileProcessorConfig = () =>
  useRequest<object, { processorId: string; config: unknown }>(
    { url: NodeIPCServerUrl.FileProcessorConfig, method: 'post' },
    { manual: true },
  );

/** 文档转 Markdown（手动触发） */
export const useFileProcessorDocumentToMarkdown = () =>
  useRequest<
    { markdown: string },
    { filePath: string; processorId?: string; config?: Record<string, unknown> }
  >(
    { url: NodeIPCServerUrl.FileProcessorDocumentToMarkdown, method: 'post' },
    { manual: true },
  );

/** 检查处理器可用性（手动触发） */
export const useFileProcessorCheckAvailability = () =>
  useRequest<{ available: boolean }, { processorId: string }>(
    { url: NodeIPCServerUrl.FileProcessorCheckAvailability, method: 'post' },
    { manual: true },
  );

/** 获取指定能力的所有可用处理器列表（手动触发） */
export const useFileProcessorListCapabilities = () =>
  useRequest<
    { processors: Array<{ id: string; name: string }> },
    { feature: string }
  >(
    { url: NodeIPCServerUrl.FileProcessorListCapabilities, method: 'post' },
    { manual: true },
  );
