export enum TaskStatusKeys {
  Wait = 'WAIT',
  Stop = 'STOP',
  Open = 'OPEN',
}

export const TaskStatusDict = {
  [TaskStatusKeys.Wait]: '等待',
  [TaskStatusKeys.Stop]: '停止',
  [TaskStatusKeys.Open]: '打开',
};
