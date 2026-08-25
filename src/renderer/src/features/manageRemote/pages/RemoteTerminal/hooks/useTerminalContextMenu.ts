import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { useContextMenu } from '../../../providers';
import {
  MacContextActionKeys,
  MacContextMenuConfigs,
  MacContextMenuKeys,
  type MacMenuItem,
} from '../../../consts';
import {
  useBuildCodeCliTerminalOrder,
  useGetCodeCliConfigsLite,
} from '../../../../../apis/aiRuntime/codeCli';
import { useProjectList } from '../../../../../features/project/apis/project';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../shared/data/presets/codeCliTools';
import type {
  CodeCli,
  CodeCliConfigs,
} from '../../../../../../../shared/types/codeCli';
import type { ProjectModel } from '../../../../../../../main/utils/nodeServer/types/project/basicsTypes';
import type { TerminalSocketSessionApi } from '../components/TerminalSessionView';

// info 编码 CLI 二级/三级子菜单最大滚动高度（工具与项目较多时滚动展示）
const TERMINAL_CLI_SUB_MENU_MAX_HEIGHT = 450;

// info 终端右键当前会话快照（右键时记录，供动作处理器使用）
type TerminalSessionSnapshot = {
  sessionId?: string;
  socketApi?: TerminalSocketSessionApi;
};

// info 转义 PowerShell 单引号字符串内的单引号
const escapePowerShellSingleQuote = (value: string): string =>
  value.replace(/'/g, "''");

// info 将命令串编码为 UTF-16LE Base64（PowerShell Unicode 解码），避免含凭据的命令明文回显到终端
const toUtf16LeBase64 = (value: string): string => {
  const bytes: number[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    bytes.push(code & 0xff, (code >> 8) & 0xff);
  }
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
};

// info 从编码 CLI 配置快照与项目列表构建终端可用工具三级菜单：
// info 仅保留终端型工具（launchKind === 'terminal'），过滤 Web 托管型（如 DeepSeek Harness）
function buildTerminalCodeCliMenuItems(
  configs: CodeCliConfigs,
  projects: ProjectModel[],
): MacMenuItem[] {
  return Object.entries(configs)
    .filter(
      ([, state]) =>
        state &&
        (state.installStatus === 'installed' ||
          state.installStatus === 'installed-system'),
    )
    .map<MacMenuItem | null>(([toolId]) => {
      const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCli];
      // info Web 托管型工具不支持终端内启动，直接过滤
      if (preset?.launchKind !== 'terminal') {
        return null;
      }
      return {
        label: preset?.name ?? toolId,
        maxHeight: TERMINAL_CLI_SUB_MENU_MAX_HEIGHT,
        children: [
          {
            label: '直接打开',
            action: MacContextActionKeys.OpenCodeCli,
            params: { toolId },
          },
          ...projects.map((project) => ({
            label: project.projectName,
            action: MacContextActionKeys.OpenCodeCli,
            params: { toolId, projectId: project.id },
          })),
        ],
      };
    })
    .filter((item): item is MacMenuItem => item !== null);
}

/**
 * 远程终端内容区右键菜单处理钩子
 * 在终端页面弹出「编码 CLI」菜单，点击后在当前激活终端会话内启动对应工具
 */
export const useTerminalContextMenu = () => {
  // info 右键菜单上下文：showAt 弹出终端专属菜单
  const { showAt } = useContextMenu();

  // info 已安装编码 CLI 轻量快照
  const [, fetchCodeCliConfigsLite] = useGetCodeCliConfigsLite();
  // info 项目列表（在项目目录打开编码 CLI 用）
  const [, fetchProjectList] = useProjectList(500);
  // info 构建终端内启动编码 CLI 的命令串（含凭据 env 注入）
  const [, buildOrder] = useBuildCodeCliTerminalOrder();

  // info 已安装终端型编码 CLI 三级子菜单
  const [installedCodeCliItems, setInstalledCodeCliItems] = useState<
    MacMenuItem[]
  >([]);
  // info 项目列表缓存（打开时用于解析项目本地路径）
  const [projects, setProjects] = useState<ProjectModel[]>([]);
  // info 当前激活会话快照（右键时更新）
  const sessionRef = useRef<TerminalSessionSnapshot>({});

  // info 拉取已安装终端型编码 CLI 与项目列表，重建终端菜单
  const refreshCodeCliMenu = useCallback(async () => {
    const [cliRes, projRes] = await Promise.all([
      fetchCodeCliConfigsLite(),
      fetchProjectList(),
    ]);
    const configs = cliRes.data?.data;
    const list = projRes.data?.list;
    if (configs && Array.isArray(list)) {
      setProjects(list);
      setInstalledCodeCliItems(buildTerminalCodeCliMenuItems(configs, list));
    }
  }, [fetchCodeCliConfigsLite, fetchProjectList]);

  // info 挂载时初始化一次终端菜单
  useEffect(() => {
    void refreshCodeCliMenu();
  }, [refreshCodeCliMenu]);

  // info 在当前激活终端会话内启动编码 CLI：
  // info 构建「项目目录切换 + 完整启动命令（含凭据 env 注入）」并 Base64 编码后经 IEX 执行，
  // info 避免 API Key 等凭据以明文形式回显到终端
  const openCodeCliInSession = useCallback(
    async (toolId: string, projectId?: number) => {
      const { sessionId, socketApi } = sessionRef.current;
      if (!sessionId || !socketApi) {
        return;
      }
      const res = await buildOrder({ data: { toolId } });
      const orderInfo = res.data?.data;
      if (!orderInfo?.order) {
        return;
      }
      // info 指定项目时先切换工作目录到项目本地路径
      const project = projects.find((item) => item.id === projectId);
      const cdPart = project?.projectLocalPath
        ? `Set-Location -LiteralPath '${escapePowerShellSingleQuote(
            project.projectLocalPath,
          )}'; `
        : '';
      const command = `${cdPart}${orderInfo.order}`;
      const encoded = toUtf16LeBase64(command);
      socketApi.writeSession(
        sessionId,
        `$b='${encoded}'; IEX ([System.Text.Encoding]::Unicode.GetString([Convert]::FromBase64String($b)))\r`,
      );
    },
    [buildOrder, projects],
  );

  // info 终端菜单动作处理（供 ManageContextMenu 调用）
  const handleAction = useCallback(
    async (item: MacMenuItem) => {
      // info 打开编码 CLI：在当前激活会话内启动对应工具
      if (item.action === MacContextActionKeys.OpenCodeCli) {
        const toolId = item.params?.toolId;
        if (typeof toolId === 'string' && toolId) {
          const projectId =
            typeof item.params?.projectId === 'number'
              ? item.params.projectId
              : undefined;
          await openCodeCliInSession(toolId, projectId);
        }
        return 'handled' as const;
      }
      // info 刷新：后台重建终端菜单
      if (item.action === MacContextActionKeys.Refresh) {
        void refreshCodeCliMenu();
        return 'handled' as const;
      }
      return 'ignore' as const;
    },
    [openCodeCliInSession, refreshCodeCliMenu],
  );

  // info 终端内容区右键菜单事件处理
  const handleTerminalContextMenu = useCallback(
    (
      event: MouseEvent<HTMLDivElement>,
      activeSessionId?: string,
      socketApi?: TerminalSocketSessionApi,
    ) => {
      // info 阻断冒泡，避免触发桌面空菜单
      event.preventDefault();
      event.stopPropagation();

      // info 记录当前激活会话快照（供动作处理器写命令）
      sessionRef.current = { sessionId: activeSessionId, socketApi };

      // info 组装终端菜单：编码 CLI 三级菜单 + 刷新
      const items: MacMenuItem[] = [
        {
          label: '编码 CLI',
          children: installedCodeCliItems,
          maxHeight: TERMINAL_CLI_SUB_MENU_MAX_HEIGHT,
        },
        { label: '', type: 'hr' },
        { label: '刷新', action: MacContextActionKeys.Refresh },
      ];

      // info 弹出终端专属右键菜单（actionHandler 优先消费动作）
      showAt(
        { x: event.clientX, y: event.clientY, button: 'right' },
        items,
        MacContextMenuConfigs[MacContextMenuKeys.Desktop],
        handleAction,
      );

      // info 后台刷新已安装工具与项目列表，菜单打开时同步更新「编码 CLI」子菜单
      void refreshCodeCliMenu();
    },
    [handleAction, installedCodeCliItems, refreshCodeCliMenu, showAt],
  );

  return { handleTerminalContextMenu };
};
