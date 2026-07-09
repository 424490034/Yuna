export enum LocalDesktopKeys {
  Local = 'local',
  Serve = 'serve',
}

export const LocalDesktopDict = {
  [LocalDesktopKeys.Local]: '本地',
  [LocalDesktopKeys.Serve]: '云服务',
};

export const LocalDesktopOptions = [
  {
    label: LocalDesktopDict[LocalDesktopKeys.Local],
    value: LocalDesktopKeys.Local,
  },
  {
    label: LocalDesktopDict[LocalDesktopKeys.Serve],
    value: LocalDesktopKeys.Serve,
  },
];
