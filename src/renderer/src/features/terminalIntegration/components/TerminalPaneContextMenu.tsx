import { CaretRightOutlined } from '@ant-design/icons';
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';
import {
  useProjectOpenCmd,
  useProjectOpenCursor,
  useProjectOpenExplorer,
  useProjectOpenPowerShell,
  useProjectOpenTrae,
  useProjectOpenVscode,
} from '../../../apis/basicsOrder';
import { useQueryProjectOrderOptions } from '../../../apis/contextMenu/project';
import type {
  TerminalPaneInfo,
  TerminalProjectOption,
} from '../types/terminalPane';
import {
  useGetCodeCliConfigsLite,
  useBuildCodeCliTerminalOrder,
} from '../../../apis/aiRuntime/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../shared/data/presets/codeCliTools';
import type { CodeCli } from '../../../../../shared/types/codeCli';

// 终端右键菜单宽度
const TerminalContextMenuWidth = 180;

// 终端右键子菜单宽度
const TerminalContextSubMenuWidth = 220;

// 终端右键菜单安全边距
const TerminalContextMenuSafeMargin = 8;

// 终端右键菜单行高
const TerminalContextMenuRowHeight = 40;

// 终端右键菜单基础高度
const TerminalContextMenuBaseHeight = 143;

// 终端 Pane 右键菜单属性
type TerminalPaneContextMenuProps = {
  pane: TerminalPaneInfo;
  paneId: string;
  projectOptions: TerminalProjectOption[];
  canClose: boolean;
  children: React.ReactNode;
  onAddPane: () => void;
  onImportProject: (paneId: string, project: TerminalProjectOption) => void;
  onRunProjectOrder: (paneId: string, order: string, title?: string) => void;
  onResetLayout: () => void;
  onClosePane: (paneId: string) => void;
};

// 终端右键菜单坐标
type TerminalContextMenuPosition = {
  left: number;
  top: number;
};

type TerminalContextSubMenuType =
  | 'project'
  | 'editor'
  | 'externalTerminal'
  | 'order'
  | 'codeCli';

type TerminalEditorOpenType = 'vscode' | 'trae' | 'cursor';

type TerminalExternalOpenType = 'cmd' | 'powershell';

type TerminalProjectOrderOption = {
  name: string;
  order: string;
};

// 已安装编码 CLI 工具选项
type CodeCliOption = {
  toolId: string;
  name: string;
};

// 计算菜单收敛坐标
const getBoundedMenuPosition = (params: {
  x: number;
  y: number;
  width: number;
  height: number;
}): TerminalContextMenuPosition & { maxHeight: number } => {
  const safeBottom = window.innerHeight - TerminalContextMenuSafeMargin;
  const maxLeft = Math.max(
    TerminalContextMenuSafeMargin,
    window.innerWidth - params.width - TerminalContextMenuSafeMargin,
  );
  const maxTop = Math.max(
    TerminalContextMenuSafeMargin,
    safeBottom - params.height,
  );
  const top = Math.min(
    Math.max(params.y, TerminalContextMenuSafeMargin),
    maxTop,
  );

  return {
    left: Math.min(Math.max(params.x, TerminalContextMenuSafeMargin), maxLeft),
    top,
    maxHeight: Math.max(TerminalContextMenuRowHeight, safeBottom - top),
  };
};

// 终端 Pane 右键菜单
export const TerminalPaneContextMenu = memo<TerminalPaneContextMenuProps>(
  ({
    pane,
    paneId,
    projectOptions,
    canClose,
    children,
    onAddPane,
    onImportProject,
    onRunProjectOrder,
    onResetLayout,
    onClosePane,
  }) => {
    // 右键菜单坐标
    const [menuPoint, setMenuPoint] =
      useState<TerminalContextMenuPosition | null>(null);

    // 右键子菜单触发元素
    const [subMenuAnchor, setSubMenuAnchor] = useState<DOMRect | null>(null);

    // 右键子菜单类型
    const [subMenuType, setSubMenuType] =
      useState<TerminalContextSubMenuType>('project');

    // 右键菜单元素引用
    const menuRef = useRef<HTMLDivElement | null>(null);

    // 右键子菜单元素引用
    const subMenuRef = useRef<HTMLDivElement | null>(null);

    // 右键菜单实测顶部
    const [measuredMenuTop, setMeasuredMenuTop] = useState<number | null>(null);

    // 右键子菜单实测顶部
    const [measuredSubMenuTop, setMeasuredSubMenuTop] = useState<number | null>(
      null,
    );

    // 项目指令查询请求
    const [{ data: projectOrderMenus }, queryProjectOrderOptions] =
      useQueryProjectOrderOptions(true);

    // 已安装编码 CLI 工具列表
    const [codeCliOptions, setCodeCliOptions] = useState<CodeCliOption[]>([]);

    // 编码 CLI 配置查询请求
    const [, fetchCodeCliConfigsLite] = useGetCodeCliConfigsLite();

    // 编码 CLI 终端命令构建请求
    const [, buildCodeCliOrder] = useBuildCodeCliTerminalOrder();

    // VS Code 打开请求
    const [, openVscode] = useProjectOpenVscode();

    // Trae 打开请求
    const [, openTrae] = useProjectOpenTrae();

    // Cursor 打开请求
    const [, openCursor] = useProjectOpenCursor();

    // CMD 打开请求
    const [, openCmd] = useProjectOpenCmd();

    // PowerShell 打开请求
    const [, openPowerShell] = useProjectOpenPowerShell();

    // 资源管理器打开请求
    const [, openExplorer] = useProjectOpenExplorer();

    // 项目内部指令列表
    const projectOrderOptions = useMemo<TerminalProjectOrderOption[]>(() => {
      return (projectOrderMenus || [])
        .flatMap((menu) => menu.opts || [])
        .map((item) => item as { name?: string; order?: string })
        .filter((item): item is TerminalProjectOrderOption =>
          Boolean(item.name && item.order),
        );
    }, [projectOrderMenus]);

    // 当前 Pane 是否存在项目上下文
    const hasProjectContext = Boolean(pane.projectId && pane.path);

    // 右键菜单坐标
    const menuPosition = useMemo(() => {
      if (!menuPoint) {
        return null;
      }

      return getBoundedMenuPosition({
        x: menuPoint.left,
        y: menuPoint.top,
        width: TerminalContextMenuWidth,
        height: TerminalContextMenuBaseHeight,
      });
    }, [menuPoint]);

    // 右键子菜单坐标
    const subMenuPosition = useMemo(() => {
      if (!subMenuAnchor) {
        return null;
      }

      const subMenuItemCount =
        subMenuType === 'project'
          ? projectOptions.length
          : subMenuType === 'editor'
            ? 3
            : subMenuType === 'externalTerminal'
              ? 2
              : subMenuType === 'order'
                ? projectOrderOptions.length
                : codeCliOptions.length;
      const height = Math.max(
        TerminalContextMenuRowHeight,
        subMenuItemCount * TerminalContextMenuRowHeight + 8,
      );
      const canOpenRight =
        subMenuAnchor.right +
          TerminalContextSubMenuWidth +
          TerminalContextMenuSafeMargin <=
        window.innerWidth;
      const x = canOpenRight
        ? subMenuAnchor.right + 4
        : subMenuAnchor.left - TerminalContextSubMenuWidth - 4;

      return getBoundedMenuPosition({
        x,
        y: subMenuAnchor.top,
        width: TerminalContextSubMenuWidth,
        height,
      });
    }, [
      codeCliOptions.length,
      projectOptions.length,
      projectOrderOptions.length,
      subMenuAnchor,
      subMenuType,
    ]);

    // 关闭右键菜单
    const handleCloseMenu = useCallback(() => {
      setMenuPoint(null);
      setSubMenuAnchor(null);
      setMeasuredMenuTop(null);
      setMeasuredSubMenuTop(null);
    }, []);

    // 打开右键菜单
    const handleContextMenu = useCallback(
      (event: React.MouseEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        setMeasuredMenuTop(null);
        setMeasuredSubMenuTop(null);
        setSubMenuAnchor(null);
        setMenuPoint({
          left: event.clientX,
          top: event.clientY,
        });
      },
      [],
    );

    // 阻止菜单内部右键冒泡
    const handleMenuContextMenu = useCallback(
      (event: React.MouseEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
      },
      [],
    );

    // 处理新增命令行
    const handleAddPane = useCallback(() => {
      onAddPane();
      handleCloseMenu();
    }, [handleCloseMenu, onAddPane]);

    // 打开子菜单
    const handleOpenSubMenu = useCallback(
      (
        event: React.MouseEvent<HTMLButtonElement>,
        type: TerminalContextSubMenuType,
      ) => {
        setSubMenuType(type);
        setMeasuredSubMenuTop(null);
        setSubMenuAnchor(event.currentTarget.getBoundingClientRect());

        if (type === 'order' && pane.projectId) {
          void queryProjectOrderOptions({
            data: {
              id: pane.projectId,
            },
          });
        }

        if (type === 'codeCli') {
          void fetchCodeCliConfigsLite().then((res) => {
            const configs = res.data?.data;
            if (configs) {
              // info 仅展示已安装的编码 CLI 工具名称
              const options = Object.entries(configs)
                .filter(([, state]) => {
                  return (
                    state &&
                    (state.installStatus === 'installed' ||
                      state.installStatus === 'installed-system')
                  );
                })
                .map(([toolId]) => {
                  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCli];
                  return {
                    toolId,
                    name: preset?.name ?? toolId,
                  };
                });
              setCodeCliOptions(options);
            }
          });
        }
      },
      [fetchCodeCliConfigsLite, pane.projectId, queryProjectOrderOptions],
    );

    // 处理编辑器打开
    const handleOpenEditor = useCallback(
      async (type: TerminalEditorOpenType) => {
        if (!pane.projectId || !pane.path) {
          return;
        }

        const data = {
          projectId: pane.projectId,
          projectLocalPath: pane.path,
        };

        if (type === 'vscode') {
          await openVscode({ data });
        }

        if (type === 'trae') {
          await openTrae({ data });
        }

        if (type === 'cursor') {
          await openCursor({ data });
        }

        handleCloseMenu();
      },
      [
        handleCloseMenu,
        openCursor,
        openTrae,
        openVscode,
        pane.path,
        pane.projectId,
      ],
    );

    // 处理外部终端打开
    const handleOpenExternalTerminal = useCallback(
      async (type: TerminalExternalOpenType) => {
        if (!pane.path) {
          return;
        }

        const data = {
          projectId: pane.projectId,
          projectLocalPath: pane.path,
          order: pane.order,
        };

        if (type === 'cmd') {
          await openCmd({ data });
        }

        if (type === 'powershell') {
          await openPowerShell({ data });
        }

        handleCloseMenu();
      },
      [
        handleCloseMenu,
        openCmd,
        openPowerShell,
        pane.order,
        pane.path,
        pane.projectId,
      ],
    );

    // 处理资源管理器打开
    const handleOpenExplorer = useCallback(async () => {
      if (!pane.path) {
        return;
      }

      await openExplorer({
        data: {
          projectId: pane.projectId,
          projectLocalPath: pane.path,
        },
      });
      handleCloseMenu();
    }, [handleCloseMenu, openExplorer, pane.path, pane.projectId]);

    // 处理项目指令运行
    const handleRunProjectOrder = useCallback(
      (order: string, title?: string) => {
        onRunProjectOrder(paneId, order, title);
        handleCloseMenu();
      },
      [handleCloseMenu, onRunProjectOrder, paneId],
    );

    // 处理编码 CLI 切换：构建命令后重启当前 Pane 会话并自动执行
    const handleRunCodeCli = useCallback(
      async (toolId: string, name: string) => {
        const res = await buildCodeCliOrder({ data: { toolId } });
        const orderInfo = res.data?.data;
        if (!orderInfo) {
          return;
        }

        onRunProjectOrder(paneId, orderInfo.order, orderInfo.title || name);
        handleCloseMenu();
      },
      [buildCodeCliOrder, handleCloseMenu, onRunProjectOrder, paneId],
    );

    // 处理重新排列
    const handleResetLayout = useCallback(() => {
      onResetLayout();
      handleCloseMenu();
    }, [handleCloseMenu, onResetLayout]);

    // 处理关闭 Pane
    const handleClosePane = useCallback(() => {
      onClosePane(paneId);
      handleCloseMenu();
    }, [handleCloseMenu, onClosePane, paneId]);

    // 处理导入项目路径
    const handleImportProject = useCallback(
      (project: TerminalProjectOption) => {
        onImportProject(paneId, project);
        handleCloseMenu();
      },
      [handleCloseMenu, onImportProject, paneId],
    );

    // 根据菜单真实高度修正顶部
    useLayoutEffect(() => {
      if (!menuPosition || !menuRef.current) {
        return;
      }

      const rect = menuRef.current.getBoundingClientRect();
      const nextTop = getBoundedMenuPosition({
        x: menuPosition.left,
        y: menuPosition.top,
        width: TerminalContextMenuWidth,
        height: rect.height,
      }).top;

      setMeasuredMenuTop((currentTop) =>
        currentTop === nextTop ? currentTop : nextTop,
      );
    }, [menuPosition]);

    // 根据子菜单真实高度修正顶部
    useLayoutEffect(() => {
      if (!subMenuPosition || !subMenuRef.current) {
        return;
      }

      const rect = subMenuRef.current.getBoundingClientRect();
      const nextTop = getBoundedMenuPosition({
        x: subMenuPosition.left,
        y: subMenuPosition.top,
        width: TerminalContextSubMenuWidth,
        height: rect.height,
      }).top;

      setMeasuredSubMenuTop((currentTop) =>
        currentTop === nextTop ? currentTop : nextTop,
      );
    }, [subMenuPosition]);

    return (
      <TriggerWrapper onContextMenu={handleContextMenu}>
        {children}
        {menuPosition
          ? createPortal(
              <>
                <MenuBackdrop
                  onClick={handleCloseMenu}
                  onContextMenu={handleCloseMenu}
                />
                <MenuContent
                  ref={menuRef}
                  $left={menuPosition.left}
                  $top={measuredMenuTop ?? menuPosition.top}
                  $width={TerminalContextMenuWidth}
                  $maxHeight={menuPosition.maxHeight}
                  data-macos-context-menu
                  onContextMenu={handleMenuContextMenu}
                >
                  <MenuItem
                    type="button"
                    onClick={handleAddPane}
                    data-macos-context-menu
                  >
                    <MenuItemContent>
                      <CheckMark />
                      <MenuLabel>新建命令行</MenuLabel>
                    </MenuItemContent>
                  </MenuItem>

                  <MenuItem
                    type="button"
                    disabled={projectOptions.length === 0}
                    onMouseEnter={(event) =>
                      handleOpenSubMenu(event, 'project')
                    }
                    data-macos-context-menu
                  >
                    <MenuItemContent>
                      <CheckMark />
                      <MenuLabel>快捷导入</MenuLabel>
                    </MenuItemContent>
                    <SubMenuArrow>
                      <CaretRightOutlined />
                    </SubMenuArrow>
                  </MenuItem>
                  <MenuItem
                    type="button"
                    disabled={!hasProjectContext}
                    onMouseEnter={(event) => handleOpenSubMenu(event, 'editor')}
                    data-macos-context-menu
                  >
                    <MenuItemContent>
                      <CheckMark />
                      <MenuLabel>编辑器打开</MenuLabel>
                    </MenuItemContent>
                    <SubMenuArrow>
                      <CaretRightOutlined />
                    </SubMenuArrow>
                  </MenuItem>
                  <MenuItem
                    type="button"
                    disabled={!pane.path}
                    onMouseEnter={(event) =>
                      handleOpenSubMenu(event, 'externalTerminal')
                    }
                    data-macos-context-menu
                  >
                    <MenuItemContent>
                      <CheckMark />
                      <MenuLabel>外部终端</MenuLabel>
                    </MenuItemContent>
                    <SubMenuArrow>
                      <CaretRightOutlined />
                    </SubMenuArrow>
                  </MenuItem>
                  <MenuItem
                    type="button"
                    disabled={!pane.path}
                    onClick={handleOpenExplorer}
                    data-macos-context-menu
                  >
                    <MenuItemContent>
                      <CheckMark />
                      <MenuLabel>资源管理器打开</MenuLabel>
                    </MenuItemContent>
                  </MenuItem>
                  <MenuItem
                    type="button"
                    disabled={!hasProjectContext}
                    onMouseEnter={(event) => handleOpenSubMenu(event, 'order')}
                    data-macos-context-menu
                  >
                    <MenuItemContent>
                      <CheckMark />
                      <MenuLabel>项目内部指令</MenuLabel>
                    </MenuItemContent>
                    <SubMenuArrow>
                      <CaretRightOutlined />
                    </SubMenuArrow>
                  </MenuItem>
                  <MenuItem
                    type="button"
                    onMouseEnter={(event) =>
                      handleOpenSubMenu(event, 'codeCli')
                    }
                    data-macos-context-menu
                  >
                    <MenuItemContent>
                      <CheckMark />
                      <MenuLabel>编码 CLI</MenuLabel>
                    </MenuItemContent>
                    <SubMenuArrow>
                      <CaretRightOutlined />
                    </SubMenuArrow>
                  </MenuItem>
                  <MenuItem
                    type="button"
                    onClick={handleResetLayout}
                    data-macos-context-menu
                  >
                    <MenuItemContent>
                      <CheckMark />
                      <MenuLabel>重新排列</MenuLabel>
                    </MenuItemContent>
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem
                    type="button"
                    disabled={!canClose}
                    onClick={handleClosePane}
                    data-macos-context-menu
                  >
                    <MenuItemContent>
                      <CheckMark />
                      <MenuLabel>关闭</MenuLabel>
                    </MenuItemContent>
                  </MenuItem>
                </MenuContent>
                {subMenuPosition ? (
                  <MenuSubContent
                    ref={subMenuRef}
                    $left={subMenuPosition.left}
                    $top={measuredSubMenuTop ?? subMenuPosition.top}
                    $width={TerminalContextSubMenuWidth}
                    $maxHeight={subMenuPosition.maxHeight}
                    data-macos-context-menu
                    onContextMenu={handleMenuContextMenu}
                  >
                    {subMenuType === 'project'
                      ? projectOptions.map((project) => (
                          <MenuItem
                            key={project.id}
                            type="button"
                            title={project.projectLocalPath}
                            onClick={() => handleImportProject(project)}
                            data-macos-context-menu
                          >
                            <MenuItemContent>
                              <CheckMark />
                              <MenuLabel>{project.projectName}</MenuLabel>
                            </MenuItemContent>
                          </MenuItem>
                        ))
                      : null}
                    {subMenuType === 'editor' ? (
                      <>
                        <MenuItem
                          type="button"
                          onClick={() => handleOpenEditor('vscode')}
                          data-macos-context-menu
                        >
                          <MenuItemContent>
                            <CheckMark />
                            <MenuLabel>VS Code 打开</MenuLabel>
                          </MenuItemContent>
                        </MenuItem>
                        <MenuItem
                          type="button"
                          onClick={() => handleOpenEditor('trae')}
                          data-macos-context-menu
                        >
                          <MenuItemContent>
                            <CheckMark />
                            <MenuLabel>Trae 打开</MenuLabel>
                          </MenuItemContent>
                        </MenuItem>
                        <MenuItem
                          type="button"
                          onClick={() => handleOpenEditor('cursor')}
                          data-macos-context-menu
                        >
                          <MenuItemContent>
                            <CheckMark />
                            <MenuLabel>Cursor 打开</MenuLabel>
                          </MenuItemContent>
                        </MenuItem>
                      </>
                    ) : null}
                    {subMenuType === 'externalTerminal' ? (
                      <>
                        <MenuItem
                          type="button"
                          onClick={() => handleOpenExternalTerminal('cmd')}
                          data-macos-context-menu
                        >
                          <MenuItemContent>
                            <CheckMark />
                            <MenuLabel>CMD 打开</MenuLabel>
                          </MenuItemContent>
                        </MenuItem>
                        <MenuItem
                          type="button"
                          onClick={() =>
                            handleOpenExternalTerminal('powershell')
                          }
                          data-macos-context-menu
                        >
                          <MenuItemContent>
                            <CheckMark />
                            <MenuLabel>PowerShell 打开</MenuLabel>
                          </MenuItemContent>
                        </MenuItem>
                      </>
                    ) : null}
                    {subMenuType === 'order'
                      ? projectOrderOptions.map((projectOrder) => (
                          <MenuItem
                            key={`${projectOrder.name}-${projectOrder.order}`}
                            type="button"
                            title={projectOrder.order}
                            onClick={() =>
                              handleRunProjectOrder(
                                projectOrder.order,
                                projectOrder.name,
                              )
                            }
                            data-macos-context-menu
                          >
                            <MenuItemContent>
                              <CheckMark />
                              <MenuLabel>{projectOrder.name}</MenuLabel>
                            </MenuItemContent>
                          </MenuItem>
                        ))
                      : null}
                    {subMenuType === 'codeCli' ? (
                      codeCliOptions.length > 0 ? (
                        codeCliOptions.map((option) => (
                          <MenuItem
                            key={option.toolId}
                            type="button"
                            onClick={() =>
                              handleRunCodeCli(option.toolId, option.name)
                            }
                            data-macos-context-menu
                          >
                            <MenuItemContent>
                              <CheckMark />
                              <MenuLabel>{option.name}</MenuLabel>
                            </MenuItemContent>
                          </MenuItem>
                        ))
                      ) : (
                        <MenuItem
                          type="button"
                          disabled
                          data-macos-context-menu
                        >
                          <MenuItemContent>
                            <CheckMark />
                            <MenuLabel>暂无已安装编码 CLI 工具</MenuLabel>
                          </MenuItemContent>
                        </MenuItem>
                      )
                    ) : null}
                  </MenuSubContent>
                ) : null}
              </>,
              document.body,
            )
          : null}
      </TriggerWrapper>
    );
  },
);

TerminalPaneContextMenu.displayName = 'TerminalPaneContextMenu';

// 右键触发容器
const TriggerWrapper = styled.div`
  width: 100%;
  height: 100%;
`;

// 右键菜单遮罩层
const MenuBackdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 9999;
`;

// 右键菜单通用样式
const menuContainerStyles = `
  position: fixed;
  z-index: 10000;
  height: auto;
  min-height: 0;
  display: inline-flex;
  flex-direction: column;
  align-items: stretch;
  overflow-x: visible;
  padding: 4px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.92);
  background: rgba(38, 38, 40, 0.88);
  box-shadow: 0 18px 42px rgba(0, 0, 0, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(22px) saturate(1.4);
  -webkit-backdrop-filter: blur(22px) saturate(1.4);
  user-select: none;
  -webkit-app-region: no-drag;
`;

// 右键菜单内容容器
const MenuContent = styled.div<{
  $left: number;
  $top: number;
  $width: number;
  $maxHeight: number;
}>`
  ${menuContainerStyles}
  left: ${(props) => props.$left}px;
  top: ${(props) => props.$top}px;
  width: ${(props) => props.$width}px;
  min-width: ${(props) => props.$width}px;
  max-width: ${(props) => props.$width}px;
  max-height: ${(props) => props.$maxHeight}px;
  overflow-y: auto;
`;

// 右键菜单子菜单内容容器
const MenuSubContent = styled.div<{
  $left: number;
  $top: number;
  $width: number;
  $maxHeight: number;
}>`
  ${menuContainerStyles}
  left: ${(props) => props.$left}px;
  top: ${(props) => props.$top}px;
  width: ${(props) => props.$width}px;
  min-width: ${(props) => props.$width}px;
  max-width: ${(props) => props.$width}px;
  max-height: ${(props) => props.$maxHeight}px;
  z-index: 10001;
  overflow-y: auto;
`;

// 右键菜单普通项
const MenuItem = styled.button`
  width: 100%;
  height: 28px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  border: 0;
  border-radius: 4px;
  margin: 6px 0;
  padding: 4px 6px;
  color: rgba(255, 255, 255, 0.9);
  background: transparent;
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  text-align: left;
  cursor: pointer;
  outline: none;

  &:hover {
    color: #ffffff;
    background: rgba(10, 132, 255, 0.88);
  }

  &:disabled {
    color: rgba(255, 255, 255, 0.42);
    cursor: not-allowed;
    opacity: 1;
  }

  &:disabled:hover {
    background: transparent;
  }
`;

// 右键菜单分割线
const MenuSeparator = styled.div`
  height: 1px;
  margin: 4px 6px;
  background: rgba(255, 255, 255, 0.14);
`;

// 右键菜单内容布局
const MenuItemContent = styled.span`
  min-width: 0;
  width: 100%;
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
`;

// 右键菜单选中占位
const CheckMark = styled.span`
  width: 16px;
  flex-shrink: 0;
  text-align: center;
  opacity: 0.9;
`;

// 右键菜单文本
const MenuLabel = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// 右键菜单子菜单箭头
const SubMenuArrow = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding-left: 12px;
  padding-right: 20px;
  opacity: 0.72;
`;
