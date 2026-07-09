import {
  DeleteFive,
  Editor,
  ToBottom,
  ToTop,
  PreviewOpen,
  PlayOne,
} from '@icon-park/react';
import { VideoDesktopColor } from '../../../styles/videoDesktopColor';

export enum PlayListActionsKeys {
  Edit = 'EDIT',
  Del = 'DEL',
  Detail = 'DETAIL',
  ToTop = 'TO_TOP',
  ToDown = 'TO_DOWN',
  Player = 'PLAYER',
}

export const PlayListActionsDict = {
  [PlayListActionsKeys.Detail]: '查看合辑',
  [PlayListActionsKeys.Player]: '播放合辑',
  [PlayListActionsKeys.Edit]: '编辑',
  [PlayListActionsKeys.ToTop]: '移动到顶部',
  [PlayListActionsKeys.ToDown]: '移动到底部',
  [PlayListActionsKeys.Del]: '删除',
};

export const PlayListActionsIcon = {
  [PlayListActionsKeys.Edit]: Editor,
  [PlayListActionsKeys.Player]: PlayOne,
  [PlayListActionsKeys.Del]: DeleteFive,
  [PlayListActionsKeys.Detail]: PreviewOpen,
  [PlayListActionsKeys.ToTop]: ToTop,
  [PlayListActionsKeys.ToDown]: ToBottom,
};

export const PlayListActionsIconColor = {
  [PlayListActionsKeys.Player]: VideoDesktopColor.TitleColor,
  [PlayListActionsKeys.Edit]: VideoDesktopColor.TitleColor,
  [PlayListActionsKeys.Del]: VideoDesktopColor.ErrorColor,
  [PlayListActionsKeys.Detail]: VideoDesktopColor.TitleColor,
  [PlayListActionsKeys.ToTop]: VideoDesktopColor.TitleColor,
  [PlayListActionsKeys.ToDown]: VideoDesktopColor.TitleColor,
};

export const PlayListActionsOptions = [
  {
    label: PlayListActionsDict[PlayListActionsKeys.Player],
    value: PlayListActionsKeys.Player,
    icon: PlayListActionsIcon[PlayListActionsKeys.Player],
    color: PlayListActionsIconColor[PlayListActionsKeys.Player],
  },
  {
    label: PlayListActionsDict[PlayListActionsKeys.Detail],
    value: PlayListActionsKeys.Detail,
    icon: PlayListActionsIcon[PlayListActionsKeys.Detail],
    color: PlayListActionsIconColor[PlayListActionsKeys.Detail],
  },
  {
    label: PlayListActionsDict[PlayListActionsKeys.Edit],
    value: PlayListActionsKeys.Edit,
    icon: PlayListActionsIcon[PlayListActionsKeys.Edit],
    color: PlayListActionsIconColor[PlayListActionsKeys.Edit],
  },
  {
    label: PlayListActionsDict[PlayListActionsKeys.ToTop],
    value: PlayListActionsKeys.ToTop,
    icon: PlayListActionsIcon[PlayListActionsKeys.ToTop],
    color: PlayListActionsIconColor[PlayListActionsKeys.ToTop],
  },
  {
    label: PlayListActionsDict[PlayListActionsKeys.ToDown],
    value: PlayListActionsKeys.ToDown,
    icon: PlayListActionsIcon[PlayListActionsKeys.ToDown],
    color: PlayListActionsIconColor[PlayListActionsKeys.ToDown],
  },
  {
    label: PlayListActionsDict[PlayListActionsKeys.Del],
    value: PlayListActionsKeys.Del,
    icon: PlayListActionsIcon[PlayListActionsKeys.Del],
    color: PlayListActionsIconColor[PlayListActionsKeys.Del],
  },
];
