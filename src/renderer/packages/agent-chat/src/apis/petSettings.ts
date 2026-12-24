/** 桌宠设置接口（nodeServer POST 通道）：读取/更新设置快照 */

import type { PetSettings, PetSettingsSnapshot } from '../vendor/main/utils/petDesktop/petSettings';
import type { PetVoiceStatus } from '../vendor/main/utils/routerWin/kkDesktop/types';
import type { PetPackEntry } from '../vendor/main/utils/petDesktop/petPackScanner';
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

/** 桌宠设置 RPC 请求体（get / update 双 action） */
export interface PetSettingsRpcBody {
  /** get=读取快照 / update=写入补丁 */
  action: 'get' | 'update';
  /** update 动作的设置补丁 */
  patch?: Partial<PetSettings>;
}

/** 桌宠设置 RPC 响应（ok + 最新快照 + 皮肤包列表；失败附 error） */
export interface PetSettingsRpcResponse {
  ok: boolean;
  settings?: PetSettingsSnapshot;
  /** 已扫描的皮肤包（内置 + userData 双轨；多实例 packRoot 选项数据源） */
  packs?: PetPackEntry[];
  error?: string;
}

/** 读取桌宠设置快照（手动触发，挂载时调用） */
export const useGetPetSettings = () =>
  useRequest<PetSettingsRpcResponse, PetSettingsRpcBody>(
    {
      url: NodeIPCServerUrl.IdePetSettingsRpc,
      method: 'post',
      data: { action: 'get' },
    },
    { manual: true },
  );

/** 更新桌宠设置补丁（即改即存，手动触发） */
export const useUpdatePetSettings = () =>
  useRequest<PetSettingsRpcResponse, PetSettingsRpcBody>(
    {
      url: NodeIPCServerUrl.IdePetSettingsRpc,
      method: 'post',
    },
    { manual: true },
  );

/** 桌宠语音能力自检（TTS 引擎与本地模型就绪态；手动触发） */
export const usePetVoiceStatus = () =>
  useRequest<PetVoiceStatus, Record<string, never>>(
    {
      url: NodeIPCServerUrl.PetDesktopVoiceStatus,
      method: 'post',
    },
    { manual: true },
  );
