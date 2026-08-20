import { ContextMenuOpenBasicsOrderRequest } from '../../../../main/utils/nodeServer/server/contextMenu/basicsOrder/openWeChats';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// info 启动cmd
export const useContextMenuOpenCmd = () =>
  useRequest<void, ContextMenuOpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ContextMenuOpenCmd,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 启动资源管理器
export const useContextMenuOpenExplorer = () =>
  useRequest<void, ContextMenuOpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ContextMenuOpenExplorer,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 启动PowerShell
export const useContextMenuOpenPowerShell = () =>
  useRequest<void, ContextMenuOpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ContextMenuOpenPowerShell,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 用系统 PowerShell 打开编码 CLI 窗口（toolId 必填，projectId 可选指定项目目录）
export const useContextMenuOpenCodeCli = () =>
  useRequest<void, { toolId: string; projectId?: number }>(
    {
      url: NodeIPCServerUrl.ContextMenuOpenCodeCli,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 启动Vscode
export const useContextMenuOpenVscode = () =>
  useRequest<void, ContextMenuOpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ContextMenuOpenVscode,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 启动WeChat
export const useContextMenuOpenWeChat = () =>
  useRequest<void, ContextMenuOpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ContextMenuOpenWeChat,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 启动Idea
export const useContextMenuOpenIdea = () =>
  useRequest<void, ContextMenuOpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ContextMenuOpenIdea,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 启动AndroidStudio
export const useContextMenuOpenAndroidStudio = () =>
  useRequest<void, ContextMenuOpenBasicsOrderRequest>(
    {
      url: NodeIPCServerUrl.ContextMenuOpenAndroidStudio,
      method: 'post',
    },
    {
      manual: true,
    }
  );
