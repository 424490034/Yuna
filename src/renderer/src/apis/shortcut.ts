import { DesktopAppShortcutAddRequest } from '../../../main/utils/nodeServer/server/desktopLnk/shortcut/add';
import { DesktopAppShortcutDelRequest } from '../../../main/utils/nodeServer/server/desktopLnk/shortcut/del';
import {
  DesktopAppShortcutDetailRequest,
  DesktopAppShortcutDetailResponse,
} from '../../../main/utils/nodeServer/server/desktopLnk/shortcut/detail';
import { DesktopAppShortcutEditRequest } from '../../../main/utils/nodeServer/server/desktopLnk/shortcut/edit';
import {
  DesktopAppShortcutQueryRequest,
  DesktopAppShortcutQueryResponse,
} from '../../../main/utils/nodeServer/server/desktopLnk/shortcut/query';
import { ShortcutSourceType } from '../../../main/utils/nodeServer/types/desktopLnk/ShortcutSql';
import { NodeIPCServerUrl } from '../consts/request';
import { useRequest } from '../hooks/useRequest';
import { request } from '../utils/request';

export const useSystemShortcutAppAdd = () =>
  useRequest<void, DesktopAppShortcutAddRequest>(
    {
      url: NodeIPCServerUrl.SystemShortcutAppAdd,
      method: 'post',
    },
    {
      manual: true,
    }
  );

export const useSystemShortcutAppDel = () =>
  useRequest<void, DesktopAppShortcutDelRequest>(
    {
      url: NodeIPCServerUrl.SystemShortcutAppDel,
      method: 'post',
    },
    {
      manual: true,
    }
  );

export const useSystemShortcutAppEdit = () =>
  useRequest<void, DesktopAppShortcutEditRequest>(
    {
      url: NodeIPCServerUrl.SystemShortcutAppEdit,
      method: 'post',
    },
    {
      manual: true,
    }
  );

export const useSystemShortcutAppQuery = (type: ShortcutSourceType) =>
  useRequest<DesktopAppShortcutQueryResponse, DesktopAppShortcutQueryRequest>({
    url: NodeIPCServerUrl.SystemShortcutAppQuery,
    method: 'post',
    data: {
      type,
    },
  });

export const useSystemShortcutAppDetail = (name?: string) =>
  useRequest<DesktopAppShortcutDetailResponse, DesktopAppShortcutDetailRequest>(
    {
      url: NodeIPCServerUrl.SystemShortcutAppDetail,
      method: 'post',
      data: {
        name,
      },
    },
    {
      manual: !name,
    }
  );

export function globalShortcutQuery(data: DesktopAppShortcutQueryRequest) {
  return request<DesktopAppShortcutQueryResponse>({
    url: NodeIPCServerUrl.SystemShortcutAppQuery,
    method: 'post',
    data,
  });
}
