import { ShareFolderKeys } from '../consts/tabs';
import { OperatingFloorPage } from './OperatingFloor';
import { TaskListPage } from './TaskListPage';

export const ShareFolderTabPages = {
  [ShareFolderKeys.TaskList]: TaskListPage,
  [ShareFolderKeys.OperatingFloor]: OperatingFloorPage,
};
