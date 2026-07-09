import {
  SystemPathKeys,
  SystemPathDict,
  type SystemPathOption,
} from '../../../main/utils/nodeServer/types/computer/systemPaths';

export const SystemPathIcons = {
  [SystemPathKeys.Desktop]: 'folder_desktop',
  [SystemPathKeys.Downloads]: 'folder_download',
  [SystemPathKeys.Documents]: 'folder_document',
  [SystemPathKeys.Pictures]: 'folder_photo',
  [SystemPathKeys.Music]: 'folder_music',
  [SystemPathKeys.Videos]: 'folder_video',
};

export const SystemPathIconsRoutePrefixDict = {
  [SystemPathKeys.Desktop]: 'desktop',
  [SystemPathKeys.Downloads]: 'download',
  [SystemPathKeys.Documents]: 'document',
  [SystemPathKeys.Pictures]: 'photo',
  [SystemPathKeys.Music]: 'music',
  [SystemPathKeys.Videos]: 'video',
};

export { SystemPathKeys, SystemPathDict, SystemPathOption };
