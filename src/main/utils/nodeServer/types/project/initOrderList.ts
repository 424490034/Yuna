import { OpenOrderCompType } from '../../../../../renderer/src/features/project/consts/openOrderType';
import { InitQuickStart } from './basicsTypes';

export const OpenOrderCompTypeId = {
  [OpenOrderCompType.Vscode]: '86484591-28bd-4698-bda3-f070806e6aa5',
  [OpenOrderCompType.Explorer]: '9ef8782b-926f-4765-971b-1ef9f5b5cc31',
  [OpenOrderCompType.PowerShell]: '88a75735-2ddc-40c5-aac1-09306bd41fad',
  [OpenOrderCompType.Cmd]: 'd657603f-2b8a-4631-9ba2-71621f819652',
  [OpenOrderCompType.Idea]: 'f3933124-5d93-42e5-aa3d-19490344ed4d',
  [OpenOrderCompType.WeChat]: 'a02aaa02-d2ca-4a63-9b62-de76d0954a30',
  [OpenOrderCompType.AndroidStudio]: '44462357-6dd8-4d01-aa62-559772a086d1',
  [OpenOrderCompType.Trae]: '44462357-6dd8-4d01-aa62-965874a086d1',
  [OpenOrderCompType.Cursor]: '44462357-6dd8-4d01-aa62-745896a086d1',
};

export const InitCompList: InitQuickStart[] = [
  // {
  //   type: OpenOrderCompType.ProjectOrder,
  //   order: 'npm init',
  //   title: '项目启动',
  //   svg: ProjectOrderSvg.ProjectRun,
  //   id: '4ce6f10d-ee9c-4b2b-bec6-d16f67951ba7',
  // },
  // {
  //   type: OpenOrderCompType.ProjectOrder,
  //   order: 'npm init',
  //   title: '项目构建',
  //   svg: ProjectOrderSvg.ProjectBuild,
  //   id: '5e6f9b7c-16a0-4103-9494-6e3e75ea6838'
  // },
  // {
  //   type: OpenOrderCompType.ProjectOrder,
  //   order: 'npm init',
  //   title: '依赖安装',
  //   svg: ProjectOrderSvg.ProjectInstall,
  //   id: '2a72a925-e703-45ee-bdc0-4d37275f5541'
  // },
  {
    type: OpenOrderCompType.Vscode,
    i: OpenOrderCompTypeId[OpenOrderCompType.Vscode],
  },
  {
    type: OpenOrderCompType.Explorer,
    i: OpenOrderCompTypeId[OpenOrderCompType.Explorer],
  },
  {
    type: OpenOrderCompType.PowerShell,
    i: OpenOrderCompTypeId[OpenOrderCompType.PowerShell],
  },
  {
    type: OpenOrderCompType.Cmd,
    i: OpenOrderCompTypeId[OpenOrderCompType.Cmd],
  },
  {
    type: OpenOrderCompType.Idea,
    i: OpenOrderCompTypeId[OpenOrderCompType.Idea],
  },
  {
    type: OpenOrderCompType.WeChat,
    i: OpenOrderCompTypeId[OpenOrderCompType.WeChat],
  },
  {
    type: OpenOrderCompType.AndroidStudio,
    i: OpenOrderCompTypeId[OpenOrderCompType.AndroidStudio],
  },
  {
    type: OpenOrderCompType.Trae,
    i: OpenOrderCompTypeId[OpenOrderCompType.Trae],
  },
  {
    type: OpenOrderCompType.Cursor,
    i: OpenOrderCompTypeId[OpenOrderCompType.Cursor],
  },
];
