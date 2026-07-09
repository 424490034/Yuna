import { DownloadFilesKeys } from '../consts/tabs';
import { TaskListPage } from './TaskListPage';
import { OperatingFloorPage } from './OperatingFloor';

export const DownloadFilesTabPages = {
  [DownloadFilesKeys.TaskList]: TaskListPage,
  [DownloadFilesKeys.OperatingFloor]: OperatingFloorPage,
};
