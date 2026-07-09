import {
  DeleteFive,
  Editor,
  FolderOpen,
  ListAdd,
  Play,
  Airplay,
} from '@icon-park/react';
import { VideoDesktopColor } from '../../../styles/videoDesktopColor';

export enum MediaActionsKeys {
  Edit = 'EDIT',
  Del = 'DEL',
  Player = 'PLAYER',
  OpenFilePath = 'OPEN_FILE_PATH',
  AddPlayerMap = 'ADD_PLAYER_MAP',
  AssignMonitorPlay = 'ASSIGN_MONITOR_PLAY',
}

export const MediaActionsDict = {
  [MediaActionsKeys.Player]: '播放',
  [MediaActionsKeys.Edit]: '编辑',
  [MediaActionsKeys.AddPlayerMap]: '添加到视频合辑',
  [MediaActionsKeys.OpenFilePath]: '资源管理器打开',
  [MediaActionsKeys.Del]: '删除',
  [MediaActionsKeys.AssignMonitorPlay]: '指定显示器播放',
};

export const MediaActionsIcon = {
  [MediaActionsKeys.Edit]: Editor,
  [MediaActionsKeys.Del]: DeleteFive,
  [MediaActionsKeys.Player]: Play,
  [MediaActionsKeys.AddPlayerMap]: ListAdd,
  [MediaActionsKeys.OpenFilePath]: FolderOpen,
  [MediaActionsKeys.AssignMonitorPlay]: Airplay,
};

export const MediaActionsIconColor = {
  [MediaActionsKeys.Edit]: VideoDesktopColor.TitleColor,
  [MediaActionsKeys.Del]: VideoDesktopColor.ErrorColor,
  [MediaActionsKeys.Player]: VideoDesktopColor.TitleColor,
  [MediaActionsKeys.AddPlayerMap]: VideoDesktopColor.TitleColor,
  [MediaActionsKeys.OpenFilePath]: VideoDesktopColor.TitleColor,
  [MediaActionsKeys.AssignMonitorPlay]: VideoDesktopColor.TitleColor,
};

export const MediaActionsOptions = [
  {
    label: MediaActionsDict[MediaActionsKeys.Player],
    value: MediaActionsKeys.Player,
    icon: MediaActionsIcon[MediaActionsKeys.Player],
    color: MediaActionsIconColor[MediaActionsKeys.Player],
  },
  {
    label: MediaActionsDict[MediaActionsKeys.AssignMonitorPlay],
    value: MediaActionsKeys.AssignMonitorPlay,
    icon: MediaActionsIcon[MediaActionsKeys.AssignMonitorPlay],
    color: MediaActionsIconColor[MediaActionsKeys.AssignMonitorPlay],
  },
  {
    label: MediaActionsDict[MediaActionsKeys.Edit],
    value: MediaActionsKeys.Edit,
    icon: MediaActionsIcon[MediaActionsKeys.Edit],
    color: MediaActionsIconColor[MediaActionsKeys.Edit],
  },
  {
    label: MediaActionsDict[MediaActionsKeys.AddPlayerMap],
    value: MediaActionsKeys.AddPlayerMap,
    icon: MediaActionsIcon[MediaActionsKeys.AddPlayerMap],
    color: MediaActionsIconColor[MediaActionsKeys.AddPlayerMap],
  },
  {
    label: MediaActionsDict[MediaActionsKeys.OpenFilePath],
    value: MediaActionsKeys.OpenFilePath,
    icon: MediaActionsIcon[MediaActionsKeys.OpenFilePath],
    color: MediaActionsIconColor[MediaActionsKeys.OpenFilePath],
  },
  {
    label: MediaActionsDict[MediaActionsKeys.Del],
    value: MediaActionsKeys.Del,
    icon: MediaActionsIcon[MediaActionsKeys.Del],
    color: MediaActionsIconColor[MediaActionsKeys.Del],
  },
];
