export enum OperateFolderType {
  File = 'FILE',
  Folder = 'FOLDER',
  AssignFolder = 'ASSIGN_FOLDER',
}

export const OperateFolderTypeDict = {
  [OperateFolderType.File]: '文件',
  [OperateFolderType.Folder]: '文件夹',
  [OperateFolderType.AssignFolder]: '指定文件夹',
};
