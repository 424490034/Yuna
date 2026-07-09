export enum OpenOrderCompType {
  Vscode = 'VSCODE',
  Explorer = 'EXPLORER',
  Idea = 'IDEA',
  WeChat = 'WE-CHAT',
  Trae = 'TRAE',
  Cursor = 'CURSOR',
  AndroidStudio = 'ANDROID-STUDIO',
  PowerShell = 'POWERSHELL',
  Cmd = 'CMD',
  ProjectOrder = 'PROJECT-ORDER',
}

export const OpenOrderCompTypeDict = {
  [OpenOrderCompType.Vscode]: 'Visual Studio Code',
  [OpenOrderCompType.Explorer]: '资源管理器',
  [OpenOrderCompType.Idea]: 'IntelliJ IDEA',
  [OpenOrderCompType.WeChat]: '微信开发者工具',
  [OpenOrderCompType.Trae]: 'Trae',
  [OpenOrderCompType.Cursor]: 'cursor',
  [OpenOrderCompType.AndroidStudio]: 'Android Studio',
  [OpenOrderCompType.PowerShell]: 'Power Shell',
  [OpenOrderCompType.Cmd]: '命令提示符',
  [OpenOrderCompType.ProjectOrder]: '项目指令',
};

export const OpenOrderCompOptions = [
  {
    label: OpenOrderCompTypeDict[OpenOrderCompType.ProjectOrder],
    value: OpenOrderCompType.ProjectOrder,
  },
  {
    label: OpenOrderCompTypeDict[OpenOrderCompType.Vscode],
    value: OpenOrderCompType.Vscode,
  },
  {
    label: OpenOrderCompTypeDict[OpenOrderCompType.Explorer],
    value: OpenOrderCompType.Explorer,
  },
  {
    label: OpenOrderCompTypeDict[OpenOrderCompType.Idea],
    value: OpenOrderCompType.Idea,
  },
  {
    label: OpenOrderCompTypeDict[OpenOrderCompType.WeChat],
    value: OpenOrderCompType.WeChat,
  },
  {
    label: OpenOrderCompTypeDict[OpenOrderCompType.AndroidStudio],
    value: OpenOrderCompType.AndroidStudio,
  },
  {
    label: OpenOrderCompTypeDict[OpenOrderCompType.PowerShell],
    value: OpenOrderCompType.PowerShell,
  },
  {
    label: OpenOrderCompTypeDict[OpenOrderCompType.Cmd],
    value: OpenOrderCompType.Cmd,
  },
  {
    label: OpenOrderCompTypeDict[OpenOrderCompType.Trae],
    value: OpenOrderCompType.Trae,
  },
  {
    label: OpenOrderCompTypeDict[OpenOrderCompType.Cursor],
    value: OpenOrderCompType.Cursor,
  },
];
