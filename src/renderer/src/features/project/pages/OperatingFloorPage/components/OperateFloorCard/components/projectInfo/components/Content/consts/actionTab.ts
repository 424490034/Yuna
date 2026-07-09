export enum ProjectInfoTabKeys {
  Basics = 'basics',
  Git = 'git',
  Terminal = 'terminal',
}

export const ProjectInfoTabDict = {
  [ProjectInfoTabKeys.Basics]: '基础信息',
  [ProjectInfoTabKeys.Git]: '仓库',
  [ProjectInfoTabKeys.Terminal]: '项目终端',
};

export const ProjectInfoTabOptions = [
  {
    label: ProjectInfoTabDict[ProjectInfoTabKeys.Basics],
    value: ProjectInfoTabKeys.Basics,
  },
  {
    label: ProjectInfoTabDict[ProjectInfoTabKeys.Git],
    value: ProjectInfoTabKeys.Git,
  },
  {
    label: ProjectInfoTabDict[ProjectInfoTabKeys.Terminal],
    value: ProjectInfoTabKeys.Terminal,
  },
];
