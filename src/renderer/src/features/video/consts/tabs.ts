export enum VideoTabKeys {
  Navigator = 'NAVIGATOR',
  FormatWorkshop = 'FORMAT_WORKSHOP',
  AssembleWorkshop = 'ASSEMBLE_WORKSHOP',
}

export const VideoTabDict = {
  [VideoTabKeys.Navigator]: '导航页',
  [VideoTabKeys.FormatWorkshop]: '格式工坊',
  [VideoTabKeys.AssembleWorkshop]: '拼装工坊',
};

export const VideoTabOptions: Array<{
  value: VideoTabKeys;
  label: string;
  desc: string;
}> = [
  {
    value: VideoTabKeys.Navigator,
    label: VideoTabDict[VideoTabKeys.Navigator],
    desc: '快速导航至各功能模块，提供说明与入口按钮',
  },
  {
    value: VideoTabKeys.FormatWorkshop,
    label: VideoTabDict[VideoTabKeys.FormatWorkshop],
    desc: '批量创建视频转码任务，管理与查看任务进度与结果',
  },
  {
    value: VideoTabKeys.AssembleWorkshop,
    label: VideoTabDict[VideoTabKeys.AssembleWorkshop],
    desc: '批量创建视频音频与字幕合成任务，管理与进度查看',
  },
];
