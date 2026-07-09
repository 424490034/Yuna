export enum DownloadFilesKeys {
  TaskList = 'TASK_LIST',
  OperatingFloor = 'OPERATING_FLOOR',
}

export const DownloadFilesDict = {
  [DownloadFilesKeys.TaskList]: '任务列表',
  [DownloadFilesKeys.OperatingFloor]: '操作台',
};

export const DownloadFilesOptions = [
  {
    value: DownloadFilesKeys.TaskList,
    label: DownloadFilesDict[DownloadFilesKeys.TaskList],
  },
  {
    value: DownloadFilesKeys.OperatingFloor,
    label: DownloadFilesDict[DownloadFilesKeys.OperatingFloor],
  },
];
