export enum TaskGlobalActionsKeys {
  ResetQuickFolder = 'RESET-QUICK-FOLDER',
}

export const TaskGlobalActionsDict = {
  [TaskGlobalActionsKeys.ResetQuickFolder]: '移除所有共享任务',
};

export const TaskGlobalActionsOptions = [
  {
    label: TaskGlobalActionsDict[TaskGlobalActionsKeys.ResetQuickFolder],
    value: TaskGlobalActionsKeys.ResetQuickFolder,
  },
];
