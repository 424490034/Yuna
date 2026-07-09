import type {
  CommonFilesRootType,
} from '../../../apis/commonFiles';
import type {
  CommonFilesRootOption,
  CommonFilesSortState,
  DesktopFileViewMode,
} from './types';

// info 常用目录入口列表
export const CommonFilesRootOptions: CommonFilesRootOption[] = [
  { rootType: 'desktop' as CommonFilesRootType, label: '桌面', icon: 'win/desk' },
  { rootType: 'downloads' as CommonFilesRootType, label: '下载', icon: 'win/down' },
  { rootType: 'documents' as CommonFilesRootType, label: '文档', icon: 'win/docs' },
  { rootType: 'music' as CommonFilesRootType, label: '音乐', icon: 'win/music' },
  { rootType: 'pictures' as CommonFilesRootType, label: '图片', icon: 'win/pics' },
  { rootType: 'videos' as CommonFilesRootType, label: '视频', icon: 'win/vid' },
];

// info 常用目录缓存有效时间
export const CommonFilesListCacheMaxAge = 60 * 1000;

// info 默认排序状态
export const DefaultSortState: CommonFilesSortState = {
  key: 'name',
  direction: 'asc',
};

// info 默认视图模式
export const DefaultViewMode: DesktopFileViewMode = 'medium';
