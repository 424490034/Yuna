// info 项目依赖安装方式
export enum InstallNodeModulesTypeKeys {
  None = 'none',
  Npm = 'npm',
  Yarn = 'yarn',
  PNpm = 'pnpm',
}

export const InstallNodeModulesTypeOptions = [
  {
    label: InstallNodeModulesTypeKeys.None,
    value: InstallNodeModulesTypeKeys.None,
    disabled: true,
  },
  {
    label: InstallNodeModulesTypeKeys.Npm,
    value: InstallNodeModulesTypeKeys.Npm,
  },
  {
    label: InstallNodeModulesTypeKeys.Yarn,
    value: InstallNodeModulesTypeKeys.Yarn,
  },
  {
    label: InstallNodeModulesTypeKeys.PNpm,
    value: InstallNodeModulesTypeKeys.PNpm,
  },
];

export const InitInstallOrderDict = {
  [InstallNodeModulesTypeKeys.None]: '',
  [InstallNodeModulesTypeKeys.Npm]: 'npm i',
  [InstallNodeModulesTypeKeys.Yarn]: 'yarn install',
  [InstallNodeModulesTypeKeys.PNpm]: 'pnpm i',
};
