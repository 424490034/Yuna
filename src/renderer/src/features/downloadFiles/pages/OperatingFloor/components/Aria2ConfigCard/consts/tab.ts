import { Setting, Download, NetworkTree } from '@icon-park/react';

export enum Aria2ConfigTabKeys {
  BasicConfig = 'BASIC_CONFIG',
  DownloadConfig = 'DOWNLOAD_CONFIG',
  NetworkConfig = 'NETWORK_CONFIG',
}

export const Aria2ConfigTabDict = {
  [Aria2ConfigTabKeys.BasicConfig]: '基础配置 (Basic Config)',
  [Aria2ConfigTabKeys.DownloadConfig]: '下载配置 (Download Config)',
  [Aria2ConfigTabKeys.NetworkConfig]: '网络配置 (Network Config)',
};

export const Aria2ConfigTabOptions = [
  {
    label: Aria2ConfigTabDict[Aria2ConfigTabKeys.BasicConfig],
    value: Aria2ConfigTabKeys.BasicConfig,
    Comp: Setting,
  },
  {
    label: Aria2ConfigTabDict[Aria2ConfigTabKeys.DownloadConfig],
    value: Aria2ConfigTabKeys.DownloadConfig,
    Comp: Download,
  },
  {
    label: Aria2ConfigTabDict[Aria2ConfigTabKeys.NetworkConfig],
    value: Aria2ConfigTabKeys.NetworkConfig,
    Comp: NetworkTree,
  },
];
