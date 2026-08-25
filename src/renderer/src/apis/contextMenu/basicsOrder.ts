import { useCallback } from 'react';
import { message } from 'antd';
import { ContextMenuOpenBasicsOrderRequest } from '../../../../main/utils/nodeServer/server/contextMenu/basicsOrder/openWeChats';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../shared/data/presets/codeCliTools';
import type { CodeCli } from '../../../../shared/types/codeCli';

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

// info 从 axios 错误中提取后端抛出的中文原因（nodeServer 将 throw 字符串映射为 response.data.message）
const extractErrorMessage = (error: unknown): string | undefined =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message;

// info 打开编码 CLI 并带上启动反馈：仅对 Web 托管型工具（如 DeepSeek Harness）显示 loading toast，
// info 因需等待 Web 服务就绪较慢，期间给用户可感知提示，失败时展示后端返回的原因
export const useContextMenuOpenCodeCliWithFeedback = () => {
  const [, openCodeCli] = useContextMenuOpenCodeCli();

  // info 依据工具 launchKind 分流：目录型工具异步 spawn 立即返回，无需启动提示
  const openCodeCliWithFeedback = useCallback(
    async (toolId: string, projectId?: number) => {
      const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCli];
      if (preset?.launchKind !== 'web') {
        openCodeCli({ data: { toolId, projectId } });
        return;
      }

      // info 持久 loading toast（duration 0 不自动关闭），Web 服务就绪后由下方手动关闭
      const hideLoading = message.open({
        type: 'loading',
        content: '正在启动 DeepSeek Harness，请稍候...',
        duration: 0,
      });

      try {
        await openCodeCli({ data: { toolId, projectId } });
        hideLoading();
        message.success('DeepSeek Harness 已启动，请在打开的浏览器中操作');
      } catch (error) {
        hideLoading();
        message.error(extractErrorMessage(error) || 'DeepSeek Harness 启动失败');
      }
    },
    [openCodeCli],
  );

  return openCodeCliWithFeedback;
};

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
