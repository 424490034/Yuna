export enum TerminalOpenKeys {
  SystemStart = 'systemStart',
  InsideStart = 'insideStart',
  TerminalIntegrationStart = 'terminalIntegrationStart',
}

export const TerminalOpenDict = {
  [TerminalOpenKeys.SystemStart]: '系统终端启动',
  [TerminalOpenKeys.InsideStart]: '内部终端启动',
  [TerminalOpenKeys.TerminalIntegrationStart]: '终端集成启动',
};

export const TerminalOpenOptions = [
  {
    label: TerminalOpenDict[TerminalOpenKeys.SystemStart],
    value: TerminalOpenKeys.SystemStart,
  },
  {
    label: TerminalOpenDict[TerminalOpenKeys.InsideStart],
    value: TerminalOpenKeys.InsideStart,
  },
  {
    label: TerminalOpenDict[TerminalOpenKeys.TerminalIntegrationStart],
    value: TerminalOpenKeys.TerminalIntegrationStart,
  },
];
