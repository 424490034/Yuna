export enum CreateProjectTabKeys {
  NewProject = 'NEW_PROJECT',
  ProjectFolder = 'PROJECT_Folder',
}

export const CreateProjectTabDict = {
  [CreateProjectTabKeys.NewProject]: '服务端获取',
  [CreateProjectTabKeys.ProjectFolder]: '本地项目添加',
};

export const CreateProjectTabOptions = [
  {
    label: CreateProjectTabDict[CreateProjectTabKeys.NewProject],
    value: CreateProjectTabKeys.NewProject,
  },
  {
    label: CreateProjectTabDict[CreateProjectTabKeys.ProjectFolder],
    value: CreateProjectTabKeys.ProjectFolder,
  },
];
