import { BrowserWindow, dialog } from 'electron';
import { BasicsProject } from '../../nodeServer/store/project/basicsProject';
import { ProjectTypeKeys } from '../../../../renderer/src/consts/projectType/projectType';
import { projectBasicsInfoGet } from '../../nodeServer/utils/project';
import { getProjectOrder, getWebProjectOrder } from './projectOrder';
import { getBasicsOrder } from './runOrder';
import { isStatFolder } from '../../node/utils';

async function getBasicsProject(
  mainWindow: BrowserWindow
): Promise<Electron.MenuItemConstructorOptions[]> {
  const projectList = await BasicsProject.queryTrayAll();

  const list = await Promise.all(
    projectList.map(async (item) => {
      // info 判断是否还存在该项目
      const isHaveProject = isStatFolder(item.projectLocalPath);

      if (!isHaveProject) {
        return false;
      }
      const basicsOrderList = getBasicsOrder(item);

      if (item.projectType === ProjectTypeKeys.Web) {
        const { packageScripts } = await projectBasicsInfoGet(
          item.projectLocalPath
        );

        const list = getWebProjectOrder(item, mainWindow, packageScripts);

        return {
          label: item.projectName,
          submenu: [
            {
              label: '常规指令',
              submenu: basicsOrderList,
            },
            {
              label: '项目指令',
              submenu: list,
            },
          ],
        };
      }

      const initList = getProjectOrder(item, mainWindow);

      return {
        label: item.projectName,
        submenu: [
          {
            label: '常规指令',
            submenu: basicsOrderList,
          },
          {
            label: '项目指令',
            submenu: initList,
          },
        ],
      };
    })
  );

  return list.filter((item) => !!item) as Electron.MenuItemConstructorOptions[];
}

export async function getProjectTray(
  mainWindow: BrowserWindow
): Promise<Electron.MenuItemConstructorOptions[]> {
  const projectList = await getBasicsProject(mainWindow);

  const list = [
    projectList?.length > 0
      ? {
          label: '常规项目',
          submenu: projectList,
        }
      : false,
    {
      label: '工作流',
      click: () => {
        dialog.showMessageBoxSync({
          type: 'info',
          title: '提示',
          message: '开发中,敬请期待',
        });
      },
    },
    {
      type: 'separator',
    },
  ];
  return list.filter((item) => !!item) as Electron.MenuItemConstructorOptions[];
}
