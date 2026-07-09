import { OperatingFloorPage } from './OperatingFloorPage';
import { OverviewPage } from './OverviewPage';
import { ProjectTabKeys } from '../consts/tab';

export const ProjectTabPages = {
  [ProjectTabKeys.Overview]: OverviewPage,
  [ProjectTabKeys.OperatingFloor]: OperatingFloorPage,
};
