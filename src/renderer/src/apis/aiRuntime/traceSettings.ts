// info Trace 设置前端 API hooks
// info 使用 useRequest 与 nodeServer 通信

import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../consts/request';
import type { ElectronControlType } from '../../../../main/utils/nodeServer/types/electron/control';

/** 获取全局配置（自动加载） */
export const useSystemGlobalQuery = () =>
  useRequest<ElectronControlType>(
    { url: NodeIPCServerUrl.SystemGlobalQuery, method: 'post' },
    { manual: false },
  );
