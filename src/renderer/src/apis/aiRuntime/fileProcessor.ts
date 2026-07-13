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
