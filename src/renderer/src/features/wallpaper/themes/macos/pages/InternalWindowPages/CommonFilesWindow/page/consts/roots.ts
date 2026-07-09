import { CommonFilesRootType } from '../../../../../../../../../apis/commonFiles';
import { CommonFilesRootOption } from '../types';

// info 桌面根目录类型
const DesktopRoot = 'desktop' as CommonFilesRootType;

// info 下载根目录类型
const DownloadsRoot = 'downloads' as CommonFilesRootType;

// info 文档根目录类型
const DocumentsRoot = 'documents' as CommonFilesRootType;

// info 音乐根目录类型
const MusicRoot = 'music' as CommonFilesRootType;

// info 图片根目录类型
const PicturesRoot = 'pictures' as CommonFilesRootType;

// info 视频根目录类型
const VideosRoot = 'videos' as CommonFilesRootType;

// info 常用目录入口列表
export const CommonFilesRootOptions: CommonFilesRootOption[] = [
  {
    rootType: DesktopRoot,
    label: '桌面',
    icon: 'win/desk',
  },
  {
    rootType: DownloadsRoot,
    label: '下载',
    icon: 'win/down',
  },
  {
    rootType: DocumentsRoot,
    label: '文档',
    icon: 'win/docs',
  },
  {
    rootType: MusicRoot,
    label: '音乐',
    icon: 'win/music',
  },
  {
    rootType: PicturesRoot,
    label: '图片',
    icon: 'win/pics',
  },
  {
    rootType: VideosRoot,
    label: '视频',
    icon: 'win/vid',
  },
];
