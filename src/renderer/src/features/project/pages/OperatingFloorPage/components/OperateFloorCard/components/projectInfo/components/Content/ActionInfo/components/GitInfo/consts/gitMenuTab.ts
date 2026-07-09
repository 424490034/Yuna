export enum GitMenuTabKeys {
  File = 'file',
  Commits = 'commits',
  Stat = 'stat',
}

export const GitMenuTabDict = {
  [GitMenuTabKeys.File]: '文件',
  [GitMenuTabKeys.Commits]: '提交',
  [GitMenuTabKeys.Stat]: '贡献者',
};

export const GitMenuTabOptions = [
  {
    label: GitMenuTabDict[GitMenuTabKeys.File],
    value: GitMenuTabKeys.File,
  },
  {
    label: GitMenuTabDict[GitMenuTabKeys.Commits],
    value: GitMenuTabKeys.Commits,
  },
  {
    label: GitMenuTabDict[GitMenuTabKeys.Stat],
    value: GitMenuTabKeys.Stat,
  },
];
