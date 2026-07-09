import { DesktopLnkQueryResponse } from '../../../../main/utils/nodeServer/server/desktopLnk/query';
import { DesktopOpenFileRequest } from '../../../../main/utils/nodeServer/server/desktopLnk/openFile';
import {
  DesktopTrashFileRequest,
  DesktopTrashFileResponse,
} from '../../../../main/utils/nodeServer/server/desktopLnk/trashFile';
import { SystemSettingRequest } from '../../../../main/utils/nodeServer/server/desktopLnk/setting';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

export type { DesktopLnkQueryResponse };

export const useDesktopLnk = (manual = false) =>
  useRequest<DesktopLnkQueryResponse>(
    {
      url: NodeIPCServerUrl.DesktopLnk,
      method: 'post',
    },
    {
      manual,
    },
  );

export const useDesktopControlPanel = () =>
  useRequest(
    {
      url: NodeIPCServerUrl.DesktopControlPanel,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useDesktopFileExplorer = () =>
  useRequest(
    {
      url: NodeIPCServerUrl.DesktopFileExplorer,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useDesktopMyComputer = () =>
  useRequest(
    {
      url: NodeIPCServerUrl.DesktopMyComputer,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useDesktopNetwork = () =>
  useRequest(
    {
      url: NodeIPCServerUrl.DesktopNetwork,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useDesktopRecycleBin = () =>
  useRequest(
    {
      url: NodeIPCServerUrl.DesktopRecycleBin,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useDesktopTrashFile = () =>
  useRequest<DesktopTrashFileResponse, DesktopTrashFileRequest>(
    {
      url: NodeIPCServerUrl.DesktopTrashFile,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useDesktopSetting = () =>
  useRequest<void, SystemSettingRequest>(
    {
      url: NodeIPCServerUrl.DesktopSetting,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useDesktopDownloads = () =>
  useRequest(
    {
      url: NodeIPCServerUrl.DesktopDownloads,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useDesktopOpenFile = () =>
  useRequest<void, DesktopOpenFileRequest>(
    {
      url: NodeIPCServerUrl.DesktopOpenFile,
      method: 'post',
    },
    {
      manual: true,
    },
  );
