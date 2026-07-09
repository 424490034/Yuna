import {
  OperateFolderType,
  OperateFolderTypeDict,
} from '../../../../../../main/utils/nodeServer/types/shareFolder/taskType';

export const OperateFolderTypeOptions = [
  {
    label: OperateFolderTypeDict[OperateFolderType.File],
    value: OperateFolderType.File,
  },
  {
    label: OperateFolderTypeDict[OperateFolderType.Folder],
    value: OperateFolderType.Folder,
  },
  {
    label: OperateFolderTypeDict[OperateFolderType.AssignFolder],
    value: OperateFolderType.AssignFolder,
  },
];

export { OperateFolderType, OperateFolderTypeDict };
