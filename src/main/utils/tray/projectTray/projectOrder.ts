import { BrowserWindow } from 'electron';
import { PackageJson } from '../../../../renderer/src/types';
import { ProjectModel } from '../../nodeServer/types/project/basicsTypes';
import { runProjectOrder } from './runOrder/runProjectOrder';

export function getWebProjectOrder(
  projectModel: ProjectModel,
  mainWindow: BrowserWindow,
  packageScripts?: PackageJson
) {
  const customList = projectModel.customOrders || [];

  const order = packageScripts?.scripts || {};

  const customTrayList = customList.map((item) => {
    return {
      label: item.name,
      click: () => {
        runProjectOrder({
          title: item.name || projectModel.projectName,
          order: item.value,
          projectId: projectModel.id,
          projectName: projectModel.projectName,
          orderPath: projectModel.projectLocalPath,
          mainWindow,
        });
      },
    };
  });

  const orderList = Object.keys(order).map((item) => {
    return {
      label: item,
      click: () => {
        runProjectOrder({
          title: item || projectModel.projectName,
          order: `${projectModel.installType} run ${item}`,
          projectId: projectModel.id,
          orderPath: projectModel.projectLocalPath,
          mainWindow,
          projectName: projectModel.projectName,
        });
      },
    };
  });

  return [...customTrayList, ...orderList];
}

export function getProjectOrder(
  projectModel: ProjectModel,
  mainWindow: BrowserWindow
) {
  const customList = projectModel.customOrders || [];

  const customTrayList = customList.map((item) => {
    return {
      label: item.name,
      click: () => {
        runProjectOrder({
          title: item.name || projectModel.projectName,
          order: item.value,
          projectId: projectModel.id,
          orderPath: projectModel.projectLocalPath,
          mainWindow,
          projectName: projectModel.projectName,
        });
      },
    };
  });

  return [...customTrayList];
}
