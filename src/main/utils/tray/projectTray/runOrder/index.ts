import { WebProjectTypeKeys } from '../../../../../renderer/src/consts/projectType/webProjectType';
import {
  OpenOrderCompType,
  OpenOrderCompTypeDict,
} from '../../../../../renderer/src/features/project/consts/openOrderType';
import { ProjectControlModel } from '../../../nodeServer/store/project/control';
import { ProjectModel } from '../../../nodeServer/types/project/basicsTypes';
import { runAndroidStudio } from './runAndroidStudio';
import { runCmd } from './runCmd';
import { runExplorer } from './runExplorer';
import { runIdea } from './runIdea';
import { runPowerShell } from './runPowerShell';
import { runVscode } from './runVscode';
import { runWeChats } from './runWeChats';

type InitList = {
  type: OpenOrderCompType;
  label: string;
  click: () => void;
};

export function getBasicsOrder(
  projectModel: ProjectModel
): Electron.MenuItemConstructorOptions[] {
  // info 拿取配置
  const controlConfig = ProjectControlModel.query();

  const props = {
    projectLocalPath: projectModel.projectLocalPath,
    projectId: projectModel.id,
  };

  const init = [
    {
      type: OpenOrderCompType.Vscode,
      label: OpenOrderCompTypeDict[OpenOrderCompType.Vscode],
      click: () => {
        runVscode(props);
      },
    },
    {
      type: OpenOrderCompType.Explorer,
      label: OpenOrderCompTypeDict[OpenOrderCompType.Explorer],
      click: () => {
        runExplorer(props);
      },
    },
    controlConfig?.ideaPath && {
      type: OpenOrderCompType.Idea,
      label: OpenOrderCompTypeDict[OpenOrderCompType.Idea],
      click: () => {
        runIdea(props);
      },
    },
    controlConfig?.weChatInstallPath && {
      type: OpenOrderCompType.WeChat,
      label: OpenOrderCompTypeDict[OpenOrderCompType.WeChat],
      click: () => {
        runWeChats(props);
      },
    },
    controlConfig?.androidStudioPath && {
      type: OpenOrderCompType.AndroidStudio,
      label: OpenOrderCompTypeDict[OpenOrderCompType.AndroidStudio],
      click: () => {
        runAndroidStudio(props);
      },
    },
    {
      type: OpenOrderCompType.PowerShell,
      label: OpenOrderCompTypeDict[OpenOrderCompType.PowerShell],
      click: () => {
        runPowerShell(props);
      },
    },
    {
      type: OpenOrderCompType.Cmd,
      label: OpenOrderCompTypeDict[OpenOrderCompType.Cmd],
      click: () => {
        runCmd(props);
      },
    },
  ];
  const removeStatus = [
    projectModel.webProjectType !== WebProjectTypeKeys.Mini
      ? OpenOrderCompType.WeChat
      : false,
    projectModel.webProjectType !== WebProjectTypeKeys.App
      ? OpenOrderCompType.AndroidStudio
      : false,
  ];

  const filterList = init.filter(
    (item) => !!(item && removeStatus.indexOf(item.type) === -1)
  ) as InitList[];

  return filterList.map((item) => {
    return {
      label: `打开${item.label}`,
      click: item.click,
    };
  });
}
