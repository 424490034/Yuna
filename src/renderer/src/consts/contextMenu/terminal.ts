import { MenuData, MenuDef } from '../../reducers/menu';

export const TerminalMenuDataConfig: MenuData = {
  width: '260px',
  secwid: '200px',
};

// info 编码 CLI 菜单项标签（useContextmenuHook 动态注入已安装工具时按此匹配）
export const TerminalMenuCodeCliLabel = '编码 CLI';

export enum TerminalMenuActionType {
  OpenProject = 'OPEN-PROJECT',
  OpenVscode = 'OPEN-VSCODE',
  OpenTrae = 'OPEN-TRAE',
  OpenCursor = 'OPEN-CURSOR',
  OpenCmd = 'OPEN-CMD',
  OpenPowerShell = 'OPEN-POWERSHELL',
  OpenExplorer = 'OPEN-EXPLORER',
  OpenIdea = 'OPEN-IDEA',
  OpenCustomOrder = 'OPEN-CUSTOM-ORDER',
  OpenOrder = 'OPEN-ORDER',
  OpenInsideTerminal = 'OPEN-INSIDE-TERMINAL',
  CopyTerminalSelectText = 'COPY-TERMINAL-SELECT-TEXT',
  PasteTerminalText = 'PASTE-TERMINAL-TEXT',
  ProjectTop = 'PROJECT-TOP',
  SwitchCodeCli = 'SWITCH-CODE-CLI',
}

export const TerminalMenus: MenuDef[] = [
  {
    name: '复制',
    action: TerminalMenuActionType.CopyTerminalSelectText,
    icon: 'ui/copy',
  },
  {
    name: '粘贴',
    action: TerminalMenuActionType.PasteTerminalText,
    icon: 'ui/paste',
  },
  {
    type: 'hr',
  },
  {
    name: '项目管理打开',
    action: TerminalMenuActionType.OpenProject,
    icon: 'project-manage',
  },
  {
    name: '资源管理器打开',
    action: TerminalMenuActionType.OpenExplorer,
    icon: 'explorer',
  },
  {
    type: 'hr',
  },
  // info 编码 CLI 子菜单（已安装工具由 useContextmenuHook 动态注入 opts）
  {
    name: TerminalMenuCodeCliLabel,
    action: TerminalMenuActionType.SwitchCodeCli,
    opts: [],
  },
  {
    type: 'hr',
  },
  {
    name: 'Visual Studio Code 打开项目',
    action: TerminalMenuActionType.OpenVscode,
    icon: 'vsCode',
  },
  {
    name: 'Trae 打开项目',
    action: TerminalMenuActionType.OpenTrae,
    icon: 'trae',
  },
  {
    name: 'Cursor 打开项目',
    action: TerminalMenuActionType.OpenCursor,
    icon: 'cursor',
  },
  {
    type: 'hr',
  },
  {
    name: '系统 cmd 打开',
    action: TerminalMenuActionType.OpenCmd,
    icon: 'cmd',
  },
  {
    name: '系统 Power Shell 打开',
    action: TerminalMenuActionType.OpenPowerShell,
    icon: 'powershell',
  },
];
