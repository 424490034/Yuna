import { Airplay, Editor, FolderOpen, ListAdd, Play } from '@icon-park/react';
import { VideoDesktopColor } from '../../../styles/videoDesktopColor';

export enum PlayListWallpaperActionsKeys {
  Edit = 'EDIT',
  Player = 'PLAYER',
  OpenFilePath = 'OPEN_FILE_PATH',
  RemovePlayerMap = 'REMOVE_PLAYER_MAP',
  AssignMonitorPlay = 'ASSIGN_MONITOR_PLAY',
}

export const PlayListWallpaperActionsDict = {
  [PlayListWallpaperActionsKeys.Player]: '播放',
  [PlayListWallpaperActionsKeys.Edit]: '编辑',
  [PlayListWallpaperActionsKeys.RemovePlayerMap]: '从视频合辑移除',
  [PlayListWallpaperActionsKeys.OpenFilePath]: '资源管理器打开',
  [PlayListWallpaperActionsKeys.AssignMonitorPlay]: '指定显示器播放',
};

export const PlayListWallpaperActionsIcon = {
  [PlayListWallpaperActionsKeys.Edit]: Editor,
  [PlayListWallpaperActionsKeys.Player]: Play,
  [PlayListWallpaperActionsKeys.RemovePlayerMap]: ListAdd,
  [PlayListWallpaperActionsKeys.OpenFilePath]: FolderOpen,
  [PlayListWallpaperActionsKeys.AssignMonitorPlay]: Airplay,
};

export const PlayListWallpaperActionsIconColor = {
  [PlayListWallpaperActionsKeys.Edit]: VideoDesktopColor.TitleColor,
  [PlayListWallpaperActionsKeys.Player]: VideoDesktopColor.TitleColor,
  [PlayListWallpaperActionsKeys.RemovePlayerMap]: VideoDesktopColor.TitleColor,
  [PlayListWallpaperActionsKeys.OpenFilePath]: VideoDesktopColor.TitleColor,
  [PlayListWallpaperActionsKeys.AssignMonitorPlay]:
    VideoDesktopColor.TitleColor,
};

export const PlayListWallpaperActionsOptions = [
  {
    label: PlayListWallpaperActionsDict[PlayListWallpaperActionsKeys.Player],
    value: PlayListWallpaperActionsKeys.Player,
    icon: PlayListWallpaperActionsIcon[PlayListWallpaperActionsKeys.Player],
    color:
      PlayListWallpaperActionsIconColor[PlayListWallpaperActionsKeys.Player],
  },
  {
    label:
      PlayListWallpaperActionsDict[
        PlayListWallpaperActionsKeys.AssignMonitorPlay
      ],
    value: PlayListWallpaperActionsKeys.AssignMonitorPlay,
    icon: PlayListWallpaperActionsIcon[
      PlayListWallpaperActionsKeys.AssignMonitorPlay
    ],
    color:
      PlayListWallpaperActionsIconColor[
        PlayListWallpaperActionsKeys.AssignMonitorPlay
      ],
  },
  {
    label: PlayListWallpaperActionsDict[PlayListWallpaperActionsKeys.Edit],
    value: PlayListWallpaperActionsKeys.Edit,
    icon: PlayListWallpaperActionsIcon[PlayListWallpaperActionsKeys.Edit],
    color: PlayListWallpaperActionsIconColor[PlayListWallpaperActionsKeys.Edit],
  },
  {
    label:
      PlayListWallpaperActionsDict[
        PlayListWallpaperActionsKeys.RemovePlayerMap
      ],
    value: PlayListWallpaperActionsKeys.RemovePlayerMap,
    icon: PlayListWallpaperActionsIcon[
      PlayListWallpaperActionsKeys.RemovePlayerMap
    ],
    color:
      PlayListWallpaperActionsIconColor[
        PlayListWallpaperActionsKeys.RemovePlayerMap
      ],
  },
  {
    label:
      PlayListWallpaperActionsDict[PlayListWallpaperActionsKeys.OpenFilePath],
    value: PlayListWallpaperActionsKeys.OpenFilePath,
    icon: PlayListWallpaperActionsIcon[
      PlayListWallpaperActionsKeys.OpenFilePath
    ],
    color:
      PlayListWallpaperActionsIconColor[
        PlayListWallpaperActionsKeys.OpenFilePath
      ],
  },
];
