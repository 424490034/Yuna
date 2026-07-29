import { ProjectModel } from '../../../../../../../../../../../../../../main/utils/nodeServer/types/project/basicsTypes';
import { ProjectControl } from '../../../../../../../../../../../../../../main/utils/nodeServer/types/project/controlType';
import { OpenOrderCompType } from '../../../../../../../../../../consts/openOrderType';
import { OpenAndroidStudio } from './OpenAndroidStudio';
import { OpenCmd } from './OpenCmd';
import { OpenCursor } from './OpenCursor';
import { OpenExplorer } from './OpenExplorer';
import { OpenIdea } from './OpenIdea';
import { OpenPowerShell } from './OpenPowerShell';
import { OpenProjectOrder } from './OpenProjectOrder';
import { OpenTrae } from './OpenTrae';
import { OpenVscode } from './OpenVscode';
import { OpenWeChat } from './OpenWeChat';

import type { JSX } from "react";

export type OpenOrderProps = {
  controlData?: ProjectControl;
  projectModel?: ProjectModel;
  svg?: JSX.Element;
  title?: string;
  order?: string;
  isShowTooltip?: boolean;
  onRefresh?: () => void;
};

export const OpenOrderComp = {
  [OpenOrderCompType.Vscode]: OpenVscode,
  [OpenOrderCompType.Explorer]: OpenExplorer,
  [OpenOrderCompType.Idea]: OpenIdea,
  [OpenOrderCompType.WeChat]: OpenWeChat,
  [OpenOrderCompType.AndroidStudio]: OpenAndroidStudio,
  [OpenOrderCompType.PowerShell]: OpenPowerShell,
  [OpenOrderCompType.Cmd]: OpenCmd,
  [OpenOrderCompType.ProjectOrder]: OpenProjectOrder,
  [OpenOrderCompType.Trae]: OpenTrae,
  [OpenOrderCompType.Cursor]: OpenCursor,
};
