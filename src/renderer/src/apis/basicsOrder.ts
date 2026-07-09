import { OpenBasicsOrderRequest } from '../../../main/utils/nodeServer/server/project/basicsOrder/openWeChats';
import { NodeIPCServerUrl } from '../consts/request';
import { useRequest } from '../hooks/useRequest';

// info 启动cmd
export const useProjectOpenCmd = () =>
  useRequest<void, OpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ProjectOpenCmd,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 启动Trae
export const useProjectOpenTrae = () =>
  useRequest<void, OpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ProjectOpenTrae,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 启动Cursor
export const useProjectOpenCursor = () =>
  useRequest<void, OpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ProjectOpenCursor,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 启动资源管理器
export const useProjectOpenExplorer = () =>
  useRequest<void, OpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ProjectOpenExplorer,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 启动PowerShell
export const useProjectOpenPowerShell = () =>
  useRequest<void, OpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ProjectOpenPowerShell,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 启动Vscode
export const useProjectOpenVscode = () =>
  useRequest<void, OpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ProjectOpenVscode,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 启动WeChat
export const useProjectOpenWeChat = () =>
  useRequest<void, OpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ProjectOpenWeChat,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 启动Idea
export const useProjectOpenIdea = () =>
  useRequest<void, OpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ProjectOpenIdea,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 启动AndroidStudio
export const useProjectOpenAndroidStudio = () =>
  useRequest<void, OpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ProjectOpenAndroidStudio,
      method: 'post',
    },
    {
      manual: true,
    }
  );
