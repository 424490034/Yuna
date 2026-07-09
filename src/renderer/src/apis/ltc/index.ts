import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// 从后端导入类型定义
import type { LTCOptions, LTCResult } from '../../../../main/utils/ltc';
import type { CallLTCToolResponse } from '../../../../main/utils/nodeServer/server/ltc/callLTCTool';
import type { GetLTCVersionResponse } from '../../../../main/utils/nodeServer/server/ltc/getLTCVersion';
import type { GetLTCHelpResponse } from '../../../../main/utils/nodeServer/server/ltc/getLTCHelp';
import { LTCConfigQueryResponse } from '../../../../main/utils/nodeServer/server/ltc/config/query';
import { EditLTCConfigRequest } from '../../../../main/utils/nodeServer/server/ltc/config/edit';

// 导出类型定义供外部使用
export type { LTCOptions, LTCResult };
export type {
  LTCFormat,
  LTCPlatform,
  LTCMergeMode,
} from '../../../../main/utils/ltc';

/**
 * 调用LTC工具进行歌词转换
 * 支持网易云音乐和QQ音乐的歌词下载和转换
 * @param options LTC工具调用参数
 * @returns 返回LTC工具调用结果
 */
export const useCallLTCTool = (options: LTCOptions) =>
  useRequest<CallLTCToolResponse, LTCOptions>(
    {
      url: NodeIPCServerUrl.LTCCallTool,
      method: 'post',
      data: options,
    },
    {
      manual: true, // 手动触发，避免自动执行
    },
  );

/**
 * 获取LTC工具版本信息
 * @returns 返回LTC工具版本信息
 */
export const useGetLTCVersion = () =>
  useRequest<GetLTCVersionResponse, null>(
    {
      url: NodeIPCServerUrl.LTCGetVersion,
      method: 'post',
    },
    {
      manual: true, // 手动触发，避免自动执行
    },
  );

/**
 * 获取LTC工具帮助信息
 * @returns 返回LTC工具帮助信息
 */
export const useGetLTCHelp = () =>
  useRequest<GetLTCHelpResponse, null>(
    {
      url: NodeIPCServerUrl.LTCGetHelp,
      method: 'post',
    },
    {
      manual: true, // 手动触发，避免自动执行
    },
  );

// 查询LTC配置
export const useLTCConfigQuery = () =>
  useRequest<LTCConfigQueryResponse, null>(
    {
      url: NodeIPCServerUrl.LTCConfigQuery,
      method: 'post',
    },
    {
      manual: true, // 手动触发，避免自动执行
    },
  );

// 编辑LTC配置
export const useLTCConfigEdit = () =>
  useRequest<string, EditLTCConfigRequest>(
    {
      url: NodeIPCServerUrl.LTCConfigEdit,
      method: 'post',
    },
    {
      manual: true, // 手动触发，避免自动执行
    },
  );
