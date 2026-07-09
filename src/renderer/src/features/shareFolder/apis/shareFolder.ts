import { EditShareFolderAutoStartStatusRequest } from '../../../../../main/utils/nodeServer/server/shareFolder/taskList/autoStartStatus';
import { CreateShareFolderRequest } from '../../../../../main/utils/nodeServer/server/shareFolder/taskList/create';
import { DelShareFolderRequest } from '../../../../../main/utils/nodeServer/server/shareFolder/taskList/del';
import { EditShareFolderRequest } from '../../../../../main/utils/nodeServer/server/shareFolder/taskList/edit';
import { EditExtendJsonRequest } from '../../../../../main/utils/nodeServer/server/shareFolder/taskList/editExtendJson';
import {
  QueryShareTaskInfoRequest,
  QueryShareTaskInfoResponse,
} from '../../../../../main/utils/nodeServer/server/shareFolder/taskList/info';
import { EditShareFolderOpenFolderListenStatusRequest } from '../../../../../main/utils/nodeServer/server/shareFolder/taskList/openFolderListenStatus';
import {
  QueryShareTaskRequest,
  QueryShareTaskResponse,
} from '../../../../../main/utils/nodeServer/server/shareFolder/taskList/query';
import { EditShareFolderStatusRequest } from '../../../../../main/utils/nodeServer/server/shareFolder/taskList/status';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

export const useShareFolderAdd = () =>
  useRequest<void, CreateShareFolderRequest>(
    {
      url: NodeIPCServerUrl.ShareFolderAdd,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useShareFolderDel = () =>
  useRequest<void, DelShareFolderRequest>(
    {
      url: NodeIPCServerUrl.ShareFolderDel,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useShareFolderList = () =>
  useRequest<QueryShareTaskResponse, QueryShareTaskRequest>({
    url: NodeIPCServerUrl.ShareFolderList,
    method: 'post',
  });

export const useShareFolderEdit = () =>
  useRequest<void, EditShareFolderRequest>(
    {
      url: NodeIPCServerUrl.ShareFolderEdit,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useShareFolderInfo = () =>
  useRequest<QueryShareTaskInfoResponse, QueryShareTaskInfoRequest>(
    {
      url: NodeIPCServerUrl.ShareFolderInfo,
      method: 'post',
    },
    {
      manual: true,
    },
  );
export const useShareFolderEditStatus = () =>
  useRequest<void, EditShareFolderStatusRequest>(
    {
      url: NodeIPCServerUrl.ShareFolderEditStatus,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useShareFolderStartAllTask = () =>
  useRequest<void, void>(
    {
      url: NodeIPCServerUrl.ShareFolderStartAllTask,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useShareFolderStopAllTask = () =>
  useRequest<void, void>(
    {
      url: NodeIPCServerUrl.ShareFolderStopAllTask,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useShareFolderClearAllTask = () =>
  useRequest<void, void>(
    {
      url: NodeIPCServerUrl.ShareFolderClearAllTask,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useShareFolderEditAutoStartStatus = () =>
  useRequest<void, EditShareFolderAutoStartStatusRequest>(
    {
      url: NodeIPCServerUrl.ShareFolderEditAutoStartStatus,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useShareFolderEditOpenFolderListenStatus = () =>
  useRequest<void, EditShareFolderOpenFolderListenStatusRequest>(
    {
      url: NodeIPCServerUrl.ShareFolderEditFolderListenStatus,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useShareFolderEditExtendJsonStatus = () =>
  useRequest<void, EditExtendJsonRequest>(
    {
      url: NodeIPCServerUrl.ShareFolderEditExtendJsonStatus,
      method: 'post',
    },
    {
      manual: true,
    },
  );
