export enum WebProjectTypeKeys {
  Web = 'WEB',
  Mobile = 'MOBILE',
  Electron = 'ELECTRON',
  Node = 'NODE',
  Mini = 'MINI',
  App = 'APP',
}

export const WebProjectTypeDict = {
  [WebProjectTypeKeys.Web]: '浏览器端',
  [WebProjectTypeKeys.Mobile]: '移动端',
  [WebProjectTypeKeys.Electron]: '桌面端',
  [WebProjectTypeKeys.Node]: '服务端',
  [WebProjectTypeKeys.Mini]: '小程序端',
  [WebProjectTypeKeys.App]: 'app端',
};

export const WebProjectTypeOptions = [
  {
    label: WebProjectTypeDict[WebProjectTypeKeys.Web],
    value: WebProjectTypeKeys.Web,
  },
  {
    label: WebProjectTypeDict[WebProjectTypeKeys.Mobile],
    value: WebProjectTypeKeys.Mobile,
  },
  {
    label: WebProjectTypeDict[WebProjectTypeKeys.Electron],
    value: WebProjectTypeKeys.Electron,
  },
  {
    label: WebProjectTypeDict[WebProjectTypeKeys.Node],
    value: WebProjectTypeKeys.Node,
  },
  {
    label: WebProjectTypeDict[WebProjectTypeKeys.Mini],
    value: WebProjectTypeKeys.Mini,
  },
  {
    label: WebProjectTypeDict[WebProjectTypeKeys.App],
    value: WebProjectTypeKeys.App,
  },
];
