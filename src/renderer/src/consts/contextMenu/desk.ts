import { ProjectTabKeys } from '../../features/project/consts/tab';
import { OperateFloorTabKeys } from '../../features/project/pages/OperatingFloorPage/components/OperateFloorCard/consts/tab';
import { MenuData, MenuDef } from '../../reducers/menu';

export const DeskMenuDataConfig: MenuData = {
  width: '310px',
  secwid: '200px',
};

export enum DesktopMenuActionType {
  WallpaperOpenOrClose = 'WALLPAPER-OPEN-OR-CLOSE',
  WallpaperLastVideo = 'WALLPAPER-LAST-VIDEO',
  WallpaperNextVideo = 'WALLPAPER-NEXT-VIDEO',
}

export const DeskMenus: MenuDef[] = [
  {
    name: '查看',
    icon: 'view',
    type: 'svg',
    opts: [
      {
        name: '大图标',
        action: 'changeIconSize',
        payload: 'large',
      },
      {
        name: '中等图标',
        action: 'changeIconSize',
        payload: 'medium',
      },
      {
        name: '小图标',
        action: 'changeIconSize',
        payload: 'small',
        dot: true,
      },
      {
        type: 'hr',
      },
      {
        name: '显示桌面图标',
        action: 'deskHide',
        check: true,
      },
      {
        name: '显示系统应用图标',
        action: 'systemDeskHide',
        check: true,
      },
    ],
  },
  {
    name: '排列方式',
    icon: 'sort',
    type: 'svg',
    opts: [
      {
        name: '名称',
        action: 'changeSort',
        payload: 'name',
      },
      {
        name: '大小',
        action: 'changeSort',
        payload: 'size',
      },
      {
        name: '修改日期',
        action: 'changeSort',
        payload: 'date',
      },
    ],
  },
  {
    name: '刷新',
    action: 'refresh',
    type: 'svg',
    icon: 'refresh',
  },
  {
    type: 'hr',
  },
  // {
  //   name: '新建',
  //   icon: 'New',
  //   type: 'svg',
  //   opts: [
  //     {
  //       name: '文件夹',
  //     },
  //     {
  //       name: '快捷方式',
  //     },
  //     {
  //       name: '文本文档',
  //     },
  //     {
  //       name: '压缩文件',
  //     },
  //   ],
  // },
  // {
  //   type: 'hr',
  // },
  {
    name: '显示设置',
    icon: 'display',
    type: 'svg',
    action: 'SETTINGS',
    payload: 'full',
  },
  {
    name: '个性化',
    icon: 'personalize',
    type: 'svg',
    action: 'SETTINGS',
    payload: 'full',
  },
  {
    name: '下一个桌面背景',
    action: 'WALLNEXT',
  },
  {
    type: 'hr',
  },
  {
    name: '在终端中打开',
    icon: 'terminal',
    action: 'OPENTERM',
    payload: 'C:\\',
  },
  {
    name: '项目管理列表',
    icon: 'project-manage',
    action: 'OPEN-PROJECT-DESK',
    payload: OperateFloorTabKeys.ProjectList,
    params: {
      projectTabKey: ProjectTabKeys.OperatingFloor,
      operateFloorTabKey: OperateFloorTabKeys.ProjectList,
    },
  },
  {
    name: '乐享壁纸',
    icon: 'desktops',
    opts: [
      {
        name: '开启/关闭壁纸',
        action: DesktopMenuActionType.WallpaperOpenOrClose,
      },
      {
        name: '上一壁纸',
        action: DesktopMenuActionType.WallpaperLastVideo,
      },
      {
        name: '下一壁纸',
        action: DesktopMenuActionType.WallpaperNextVideo,
      },
    ],
  },
  {
    type: 'hr',
  },
  {
    name: '软件最小化',
    icon: 'minAppIcon',
    action: 'MINAPP',
    type: 'svg',
  },
  {
    name: '软件最大化',
    icon: 'maximize',
    action: 'OPEN-MAX-APP',
    type: 'svg',
  },
  {
    name: '软件关闭',
    icon: 'close-icon',
    action: 'CLOSEAPP',
  },
];
