import { TaskStatusKeys } from './taskStatus';
import { OperateFolderType } from './taskType';

export type ShareFolderModel = {
  id: number;
  name: string;
  status: TaskStatusKeys;
  fileType: OperateFolderType;
  sharePath: string;
  autoStart: 0 | 1;
  routePrefix: string;
  extendJson?: string;
  createTime?: number;
  updateTime?: number;
  openFolderListen?: 0 | 1;
};

export type ShareFolderRequest = {
  name: string;
  fileType: OperateFolderType;
  sharePath: string;
  extendJson?: string;
  autoStart?: 0 | 1;
  routePrefix?: string;
};

export type ShareFolderExtendJson = Partial<{
  openUserOperate: 0 | 1;
  openClipboard: 0 | 1;
}>;
