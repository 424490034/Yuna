// info 项目基础分类
export enum ProjectTypeKeys {
  Web = 'WEB',
  Java = 'JAVA',
  Python = 'PYTHON',
  ReactNative = 'REACT_NATIVE',
  Go = 'GO',
  Flutter = 'FLUTTER',
}

export const ProjectTypeDict = {
  [ProjectTypeKeys.Web]: 'Web',
  [ProjectTypeKeys.Java]: 'Java',
  [ProjectTypeKeys.Python]: 'Python',
  [ProjectTypeKeys.ReactNative]: 'ReactNative',
  [ProjectTypeKeys.Go]: 'Go',
  [ProjectTypeKeys.Flutter]: 'Flutter',
};

export const ProjectTypeOptions = [
  {
    label: ProjectTypeDict[ProjectTypeKeys.Web],
    value: ProjectTypeKeys.Web,
  },
  {
    label: ProjectTypeDict[ProjectTypeKeys.Java],
    value: ProjectTypeKeys.Java,
  },
  {
    label: ProjectTypeDict[ProjectTypeKeys.Python],
    value: ProjectTypeKeys.Python,
  },

  {
    label: ProjectTypeDict[ProjectTypeKeys.ReactNative],
    value: ProjectTypeKeys.ReactNative,
  },
  {
    label: ProjectTypeDict[ProjectTypeKeys.Go],
    value: ProjectTypeKeys.Go,
  },
  {
    label: ProjectTypeDict[ProjectTypeKeys.Flutter],
    value: ProjectTypeKeys.Flutter,
  },
];
