export enum ShareFolderKeys {
  TaskList = 'TASK_LIST',
  OperatingFloor = 'OPERATING_FLOOR',
}

export const ShareFolderTabDict = {
  [ShareFolderKeys.TaskList]: '任务列表',
  [ShareFolderKeys.OperatingFloor]: '操作台',
};

export const ShareFolderTabOptions = [
  {
    label: ShareFolderTabDict[ShareFolderKeys.TaskList],
    value: ShareFolderKeys.TaskList,
  },
  {
    label: ShareFolderTabDict[ShareFolderKeys.OperatingFloor],
    value: ShareFolderKeys.OperatingFloor,
  },
];
