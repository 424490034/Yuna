// info AIControl 配置读写 API hooks（nodeServer POST 通道，落主进程 AIControlModel 存储）
// info query 响应体即配置记录本身（后端 query handler 直接返回 AIControlModel.query()，无包裹层）
// info edit 请求体为部分字段补丁（后端 AIControlModel.update 合并），响应为 'success' 字符串
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

// info AIControl 配置记录（键值对形态，与后端 AIControlModel.query() 返回一致）
export type AIControlRecord = Record<string, unknown>;

/** 查询 AIControl 配置记录（默认挂载即拉取，可传 manual 改为手动触发） */
export const useAIControlQuery = (manual = false) =>
  useRequest<AIControlRecord>(
    {
      url: NodeIPCServerUrl.AIControlQuery,
      method: 'post',
    },
    { manual },
  );

/** patch 编辑 AIControl 配置（请求体为部分字段补丁） */
export const useAIControlEdit = () =>
  useRequest<string, AIControlRecord>(
    {
      url: NodeIPCServerUrl.AIControlEdit,
      method: 'post',
    },
    { manual: true },
  );
