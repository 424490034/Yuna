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

/** 启动文件处理作业（手动触发） */
export const useFileProcessorStartJob = () =>
  useRequest<
    { jobId: string },
    {
      feature: string;
      processorId: string;
      filePath: string;
      options?: Record<string, unknown>;
    }
  >(
    { url: NodeIPCServerUrl.FileProcessorStartJob, method: 'post' },
    { manual: true },
  );

/** 获取作业状态（手动触发） */
export const useFileProcessorGetJobStatus = () =>
  useRequest<
    {
      job: {
        id: string;
        status: string;
        progress: number;
        result?: string;
        error?: string;
      } | null;
    },
    { jobId: string }
  >(
    { url: NodeIPCServerUrl.FileProcessorGetJobStatus, method: 'post' },
    { manual: true },
  );

/** 取消作业（手动触发） */
export const useFileProcessorCancelJob = () =>
  useRequest<{ success: boolean }, { jobId: string }>(
    { url: NodeIPCServerUrl.FileProcessorCancelJob, method: 'post' },
    { manual: true },
  );

/** 查询作业列表（手动触发） */
export const useFileProcessorListJobs = () =>
  useRequest<
    {
      jobs: Array<{
        id: string;
        status: string;
        progress: number;
        result?: string;
        error?: string;
      }>;
    },
    { status?: string[]; feature?: string; processorId?: string }
  >(
    { url: NodeIPCServerUrl.FileProcessorListJobs, method: 'post' },
    { manual: true },
  );
