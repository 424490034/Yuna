import { useRequest } from '../../../hooks/useRequest';
import { DesktopPlayKeys } from '../../videoDesktop/consts/desktopPlay';
import { DesktopPlayPattern } from '../../videoDesktop/consts/desktopPlayPattern';

// info 桌面壁纸数据模型
export type DesktopWallpaperModel = {
  // info 自增id
  id: number;
  // info 壁纸名称
  name: string;
  // info 壁纸类型 - 线上 or 本地
  type?: string;
  // info 壁纸备注
  remark?: string;
  // info 壁纸类型 - 图片 or 视频
  wallpaperType: string;
  // info 乐享壁纸地址
  videoPath?: string;
  // info 乐享壁纸封面地址
  videoPreviewPath?: string;
  // info 壁纸标签
  tags: string;
  // info 图片壁纸地址
  imagePath?: string;
  // info 图片壁纸动效类型
  animateType?: string;
  // info 图片选择对应动效
  imageAnimateType?: string;
  // info 音频可视化类型
  imageAudioType?: string;
  // info 音频可视化指定音乐地址
  imageAudioPath?: string;
};


// info 桌面视频播放控制配置
export type DesktopVideoPlayControlType = {
  // info 播放循环模式
  playPattern: DesktopPlayPattern;
  // info 默认全局音量
  playVolume: number;
  // info 播放|暂停
  playStatus: DesktopPlayKeys;
  // info 是否锁定控制面板
  quickLock: boolean;
  // info 当前播放视频id
  playId?: number;
  // info 当前播放视频地址
  playVideoPath?: string;
  // info 不同显示器单独播放缓存（键：wallpaperId）
  wallpaperAssignPlay?: Record<
    string,
    {
      // info 播放视频id
      playId?: number;
      // info 播放视频地址
      playVideoPath?: string;
    }
  >;
  // info 最后修改时间
  updateTime?: number;
  // info 创建时间
  createTime?: number;
  // info 乐享壁纸窗口单独通信id
  wallpaperIds?: string[];
  // info 乐享壁纸窗口单独音量
  wallpaperVolumes?: Record<string, number>;
  // info 乐享壁纸合辑指定-默认全部
  wallpaperPlayerListPattern: 'initPlayer' | number;
};

// info 通用信息响应
type InfoResponse = {
  // info 状态
  status?: string;
  // info 消息
  message?: string;
};

// info 壁纸查询请求
type WallpaperQueryRequest = {
  // info 指定壁纸ID
  id?: number;
  // info 当前页
  page?: number;
  // info 每页数量
  pageSize?: number;
};

// info 壁纸查询响应
type WallpaperQueryResponse = {
  // info 壁纸列表
  data: DesktopWallpaperModel[];
};

// info 壁纸启动请求
type WallpaperStartupRequest = {
  // info 壁纸窗口唯一标识
  wallpaperId: string;
};

// info 壁纸启动响应
type WallpaperStartupResponse = {
  // info 播放控制配置
  control: DesktopVideoPlayControlType;
  // info 启动时需要播放的壁纸
  wallpaper?: DesktopWallpaperModel;
};

// info 壁纸编辑控制请求
type WallpaperEditControlRequest = {
  // info 播放视频id
  playId?: number;
  // info 播放状态
  playStatus?: DesktopPlayKeys;
  // info 壁纸窗口ID
  wallpaperId?: string;
};

// info 上一壁纸请求
type DesktopWallpaperLastVideoRequest = {
  // info 壁纸窗口ID
  wallpaperWindowId?: string;
};

// info 下一壁纸请求
type DesktopWallpaperNextVideoRequest = {
  // info 壁纸窗口ID
  wallpaperWindowId?: string;
};

// info 播放控制编辑请求
type DesktopPlayControlEditRequest = Partial<DesktopVideoPlayControlType>;

// info 播放控制编辑响应
type DesktopPlayControlEditResponse = DesktopVideoPlayControlType &
  InfoResponse;

// info 查询壁纸列表
export const useWallpaperQuery = () =>
  useRequest<WallpaperQueryResponse, WallpaperQueryRequest>(
    {
      url: '/wallpaper/query',
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 查询壁纸窗口启动数据
export const useWallpaperStartup = () =>
  useRequest<WallpaperStartupResponse, WallpaperStartupRequest>(
    {
      url: '/wallpaper/startup',
      method: 'post',
    },
    {
      manual: true,
      autoCancel: false,
    },
  );

// info 视频切换时通知后台
export const useDesktopWallpaperEditControl = () =>
  useRequest<void, WallpaperEditControlRequest>(
    {
      url: '/desktop/wallpaper/edit/control',
      method: 'post',
    },
    {
      manual: true,
      autoCancel: false,
    },
  );

// info 切换到上一壁纸
export const useDesktopWallpaperLastVideo = () =>
  useRequest<void, DesktopWallpaperLastVideoRequest>(
    {
      url: '/desktop/wallpaper/last/video',
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 切换到下一壁纸
export const useDesktopWallpaperNextVideo = () =>
  useRequest<void, DesktopWallpaperNextVideoRequest>(
    {
      url: '/desktop/wallpaper/next/video',
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 查询播放控制配置
export const useDesktopPlayControlQuery = () =>
  useRequest<DesktopVideoPlayControlType>(
    {
      url: '/desktop/play/control/query',
      method: 'post',
    },
    {
      manual: true,
      autoCancel: false,
    },
  );

// info 编辑播放控制配置
export const useDesktopPlayControlEdit = () =>
  useRequest<DesktopPlayControlEditResponse, DesktopPlayControlEditRequest>(
    {
      url: '/desktop/play/control/edit',
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 壁纸播放列表项
export type DesktopWallpaperPlayListItem = {
  // info 播放列表id
  id: number;
  // info 播放列表名称
  name: string;
  // info 播放列表包含的壁纸
  wallpapers: DesktopWallpaperModel[];
};

// info 播放列表查询响应
type WallpaperPlayListResponse = {
  // info 播放列表列表
  list: DesktopWallpaperPlayListItem[];
};

// info 全量壁纸查询响应
type WallpaperQueryAllResponse = {
  // info 壁纸列表
  list: DesktopWallpaperModel[];
};

// info 查询壁纸合辑列表
export const useWallpaperPlayListQuery = () =>
  useRequest<WallpaperPlayListResponse, { page: number; pageSize: number }>({
    url: '/desktop/wallpaper/playList/query',
    method: 'post',
    data: { page: 1, pageSize: 2000 },
  });

// info 全量查询壁纸列表
export const useDesktopWallpaperQueryAll = () =>
  useRequest<WallpaperQueryAllResponse, { page: number; pageSize: number }>({
    url: '/desktop/wallpaper/query',
    method: 'post',
    data: { page: 1, pageSize: 3000 },
  });

