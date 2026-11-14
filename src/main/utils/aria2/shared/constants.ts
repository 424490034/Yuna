import { DOWNLOAD_FILES_PATH } from '../../../config/folderAssets';

// ============ 基础常量 ============
/** 空字符串常量 */
export const EMPTY_STRING = '';
/** 便携式可执行文件目录 */
export const PORTABLE_EXECUTABLE_DIR = DOWNLOAD_FILES_PATH;
/** 是否为便携式版本 */
export const IS_PORTABLE =
  PORTABLE_EXECUTABLE_DIR && PORTABLE_EXECUTABLE_DIR !== EMPTY_STRING;

// ============ 应用主题配置 ============
/** 应用主题选项 */
export const APP_THEME = {
  AUTO: 'auto', // 自动主题
  LIGHT: 'light', // 浅色主题
  DARK: 'dark', // 深色主题
};

// ============ 应用运行模式 ============
/** 应用运行模式 */
export const APP_RUN_MODE = {
  STANDARD: 1, // 标准模式
  TRAY: 2, // 托盘模式
  HIDE_TRAY: 3, // 隐藏托盘模式
};

// ============ 任务类型 ============
/** 添加任务类型 */
export const ADD_TASK_TYPE = {
  URI: 'uri', // URI链接任务
  TORRENT: 'torrent', // 种子文件任务
};

// ============ 任务状态 ============
/** 任务状态枚举 */
export const TASK_STATUS = {
  ACTIVE: 'active', // 活跃下载中
  WAITING: 'waiting', // 等待中
  PAUSED: 'paused', // 已暂停
  ERROR: 'error', // 错误状态
  COMPLETE: 'complete', // 下载完成
  REMOVED: 'removed', // 已移除
  SEEDING: 'seeding', // 做种中
};

// ============ 日志级别 ============
/** 日志级别数组 */
export const LOG_LEVELS = [
  'error', // 错误
  'warn', // 警告
  'info', // 信息
  'verbose', // 详细
  'debug', // 调试
  'silly', // 最详细
];

// ============ 引擎配置 ============
/** 最大目录数量 */
export const MAX_NUM_OF_DIRECTORIES = 5;
/** 引擎RPC主机地址 */
export const ENGINE_RPC_HOST = '127.0.0.1';
/** 引擎RPC端口 - 开发环境使用16800，生产环境使用16801 */
export const ENGINE_RPC_PORT = (process as unknown as NodeJS.Process).env.NODE_ENV === 'production' ? 16801 : 16800;
/** 引擎最大并发下载数 */
export const ENGINE_MAX_CONCURRENT_DOWNLOADS = 10;
/** 每个服务器最大连接数 */
export const ENGINE_MAX_CONNECTION_PER_SERVER = 64;

// ============ BT相关常量 ============
/** 未知对等节点ID */
export const UNKNOWN_PEERID =
  '%00%00%00%00%00%00%00%00%00%00%00%00%00%00%00%00%00%00%00%00';
/** 未知对等节点名称 */
export const UNKNOWN_PEERID_NAME = 'unknown';
/** 进度条图形字符 */
export const GRAPHIC = '░▒▓█';

// ============ 时间常量 ============
/** 一秒钟的毫秒数 */
export const ONE_SECOND = 1000;
/** 一分钟的毫秒数 */
export const ONE_MINUTE = ONE_SECOND * 60;
/** 一小时的毫秒数 */
export const ONE_HOUR = ONE_MINUTE * 60;
/** 一天的毫秒数 */
export const ONE_DAY = ONE_HOUR * 24;

// ============ 自动任务间隔 ============
/** 自动同步Tracker间隔（12小时） */
export const AUTO_SYNC_TRACKER_INTERVAL = ONE_HOUR * 12;
/** 自动检查更新间隔（7天） */
export const AUTO_CHECK_UPDATE_INTERVAL = ONE_DAY * 7;

// ============ BT配置限制 ============
/** BT Tracker最大长度 */
export const MAX_BT_TRACKER_LENGTH = 6144;

/**
 * @see https://github.com/ngosang/trackerslist
 */
// ============ Ngosang Tracker源地址 ============
/** Ngosang最佳Tracker列表URL */
export const NGOSANG_TRACKERS_BEST_URL =
  'https://raw.githubusercontent.com/ngosang/trackerslist/master/trackers_best.txt';
/** Ngosang最佳IP Tracker列表URL */
export const NGOSANG_TRACKERS_BEST_IP_URL =
  'https://raw.githubusercontent.com/ngosang/trackerslist/master/trackers_best_ip.txt';
/** Ngosang全部Tracker列表URL */
export const NGOSANG_TRACKERS_ALL_URL =
  'https://raw.githubusercontent.com/ngosang/trackerslist/master/trackers_all.txt';
/** Ngosang全部IP Tracker列表URL */
export const NGOSANG_TRACKERS_ALL_IP_URL =
  'https://raw.githubusercontent.com/ngosang/trackerslist/master/trackers_all_ip.txt';

// ============ Ngosang Tracker CDN地址 ============
/** Ngosang最佳Tracker列表CDN URL */
export const NGOSANG_TRACKERS_BEST_URL_CDN =
  'https://cdn.jsdelivr.net/gh/ngosang/trackerslist/trackers_best.txt';
/** Ngosang最佳IP Tracker列表CDN URL */
export const NGOSANG_TRACKERS_BEST_IP_URL_CDN =
  'https://cdn.jsdelivr.net/gh/ngosang/trackerslist/trackers_best_ip.txt';
/** Ngosang全部Tracker列表CDN URL */
export const NGOSANG_TRACKERS_ALL_URL_CDN =
  'https://cdn.jsdelivr.net/gh/ngosang/trackerslist/trackers_all.txt';
/** Ngosang全部IP Tracker列表CDN URL */
export const NGOSANG_TRACKERS_ALL_IP_URL_CDN =
  'https://cdn.jsdelivr.net/gh/ngosang/trackerslist/trackers_all_ip.txt';

/**
 * @see https://github.com/XIU2/TrackersListCollection
 */
// ============ XIU2 Tracker源地址 ============
/** XIU2最佳Tracker列表URL */
export const XIU2_TRACKERS_BEST_URL =
  'https://raw.githubusercontent.com/XIU2/TrackersListCollection/master/best.txt';
/** XIU2全部Tracker列表URL */
export const XIU2_TRACKERS_ALL_URL =
  'https://raw.githubusercontent.com/XIU2/TrackersListCollection/master/all.txt';
/** XIU2 HTTP Tracker列表URL */
export const XIU2_TRACKERS_HTTP_URL =
  'https://raw.githubusercontent.com/XIU2/TrackersListCollection/master/http.txt';

// ============ XIU2 Tracker CDN地址 ============
/** XIU2最佳Tracker列表CDN URL */
export const XIU2_TRACKERS_BEST_URL_CDN =
  'https://cdn.jsdelivr.net/gh/XIU2/TrackersListCollection/best.txt';
/** XIU2全部Tracker列表CDN URL */
export const XIU2_TRACKERS_ALL_URL_CDN =
  'https://cdn.jsdelivr.net/gh/XIU2/TrackersListCollection/all.txt';
/** XIU2 HTTP Tracker列表CDN URL */
export const XIU2_TRACKERS_HTTP_URL_CDN =
  'https://cdn.jsdelivr.net/gh/XIU2/TrackersListCollection/http.txt';

/** XIU2 Tracker黑名单URL */
export const XIU2_TRACKERS_BLACK_URL =
  'https://cdn.jsdelivr.net/gh/XIU2/TrackersListCollection/blacklist.txt';

export const TRACKER_SOURCE_OPTIONS = [
  {
    label: 'ngosang/trackerslist',
    options: [
      {
        value: NGOSANG_TRACKERS_BEST_URL,
        label: 'trackers_best.txt',
        cdn: false,
      },
      {
        value: NGOSANG_TRACKERS_BEST_IP_URL,
        label: 'trackers_best_ip.txt',
        cdn: false,
      },
      {
        value: NGOSANG_TRACKERS_ALL_URL,
        label: 'trackers_all.txt',
        cdn: false,
      },
      {
        value: NGOSANG_TRACKERS_ALL_IP_URL,
        label: 'trackers_all_ip.txt',
        cdn: false,
      },
      {
        value: NGOSANG_TRACKERS_BEST_URL_CDN,
        label: 'trackers_best.txt',
        cdn: true,
      },
      {
        value: NGOSANG_TRACKERS_BEST_IP_URL_CDN,
        label: 'trackers_best_ip.txt',
        cdn: true,
      },
      {
        value: NGOSANG_TRACKERS_ALL_URL_CDN,
        label: 'trackers_all.txt',
        cdn: true,
      },
      {
        value: NGOSANG_TRACKERS_ALL_IP_URL_CDN,
        label: 'trackers_all_ip.txt',
        cdn: true,
      },
    ],
  },
  {
    label: 'XIU2/TrackersListCollection',
    options: [
      {
        value: XIU2_TRACKERS_BEST_URL,
        label: 'best.txt',
        cdn: false,
      },
      {
        value: XIU2_TRACKERS_ALL_URL,
        label: 'all.txt',
        cdn: false,
      },
      {
        value: XIU2_TRACKERS_HTTP_URL,
        label: 'http.txt',
        cdn: false,
      },
      {
        value: XIU2_TRACKERS_BEST_URL_CDN,
        label: 'best.txt',
        cdn: true,
      },
      {
        value: XIU2_TRACKERS_ALL_URL_CDN,
        label: 'all.txt',
        cdn: true,
      },
      {
        value: XIU2_TRACKERS_HTTP_URL_CDN,
        label: 'http.txt',
        cdn: true,
      },
    ],
  },
];

// ============ 代理配置 ============
/** 代理作用域 */
export const PROXY_SCOPES = {
  DOWNLOAD: 'download', // 下载代理
  UPDATE_APP: 'update-app', // 应用更新代理
  UPDATE_TRACKERS: 'update-trackers', // Tracker更新代理
  PLUGINS: 'plugins', // 插件网络代理
};

/** 代理作用域选项数组 */
export const PROXY_SCOPE_OPTIONS = [
  PROXY_SCOPES.DOWNLOAD,
  PROXY_SCOPES.UPDATE_APP,
  PROXY_SCOPES.UPDATE_TRACKERS,
  PROXY_SCOPES.PLUGINS,
];

// ============ 文件选择配置 ============
/** 未选择任何文件 */
export const NONE_SELECTED_FILES = 'none';
/** 选择所有文件 */
export const SELECTED_ALL_FILES = 'all';

// ============ IP版本配置 ============
/** IP版本枚举 */
export const IP_VERSION = {
  V4: 4, // IPv4
  V6: 6, // IPv6
};

// ============ 登录设置 ============
/** 登录时启动选项 */
export const LOGIN_SETTING_OPTIONS = {
  // For Windows
  args: ['--opened-at-login=1'], // 启动参数
};

// ============ 托盘画布配置 ============
/** 托盘画布配置参数 */
export const TRAY_CANVAS_CONFIG = {
  WIDTH: 66, // 画布宽度
  HEIGHT: 16, // 画布高度
  ICON_WIDTH: 16, // 图标宽度
  ICON_HEIGHT: 16, // 图标高度
  TEXT_WIDTH: 46, // 文本宽度
  TEXT_FONT_SIZE: 8, // 字体大小
};

// ============ 资源标签配置 ============
/** 通用资源协议标签 */
export const COMMON_RESOURCE_TAGS = [
  'http://', // HTTP协议
  'https://', // HTTPS协议
  'ftp://', // FTP协议
  'magnet:', // 磁力链接
];
/** 迅雷资源协议标签 */
export const THUNDER_RESOURCE_TAGS = ['thunder://'];

/** 所有支持的资源标签 */
export const RESOURCE_TAGS = [
  ...COMMON_RESOURCE_TAGS,
  ...THUNDER_RESOURCE_TAGS,
];

// ============ 国际化配置 ============
/** 支持从右到左(RTL)的语言区域 */
export const SUPPORT_RTL_LOCALES = [
  /* 'العربية', Arabic */
  'ar', // 阿拉伯语
  /* 'فارسی', Persian */
  'fa', // 波斯语
  /* 'עברית', Hebrew */
  'he', // 希伯来语
  /* 'Kurdî / كوردی', Kurdish */
  'ku', // 库尔德语
  /* 'پنجابی', Western Punjabi */
  'pa', // 旁遮普语
  /* 'پښتو', Pashto, */
  'ps', // 普什图语
  /* 'سنڌي', Sindhi */
  'sd', // 信德语
  /* 'اردو', Urdu */
  'ur', // 乌尔都语
  /* 'ייִדיש', Yiddish */
  'yi', // 意第绪语
];

// ============ 文件后缀配置 ============
/** 图片文件后缀 */
export const IMAGE_SUFFIXES = [
  '.ai', // Adobe Illustrator
  '.bmp', // 位图
  '.eps', // 封装PostScript
  '.fig', // Figma设计文件
  '.gif', // GIF图片
  '.heic', // 高效图像格式
  '.icn', // 图标文件
  '.ico', // Windows图标
  '.jpeg', // JPEG图片
  '.jpg', // JPEG图片
  '.png', // PNG图片
  '.psd', // Photoshop文档
  '.raw', // 原始图像格式
  '.sketch', // Sketch设计文件
  '.svg', // 可缩放矢量图形
  '.tif', // TIFF图片
  '.webp', // WebP图片
  '.xd', // Adobe XD设计文件
];

/** 音频文件后缀 */
export const AUDIO_SUFFIXES = [
  '.aac', // 高级音频编码
  '.ape', // 无损音频压缩
  '.flac', // 自由无损音频编解码器
  '.flav', // Flash音频
  '.m4a', // MPEG-4音频
  '.mp3', // MP3音频
  '.ogg', // Ogg音频
  '.wav', // 波形音频文件
  '.wma', // Windows媒体音频
];

/** 视频文件后缀 */
export const VIDEO_SUFFIXES = [
  '.avi', // 音视频交错格式
  '.m4v', // MPEG-4视频
  '.mkv', // Matroska视频
  '.mov', // QuickTime视频
  '.mp4', // MPEG-4视频
  '.mpg', // MPEG视频
  '.rmvb', // RealMedia可变比特率
  '.vob', // DVD视频对象
  '.wmv', // Windows媒体视频
];

/** 字幕文件后缀 */
export const SUB_SUFFIXES = [
  '.ass', // 高级字幕站格式
  '.idx', // 字幕索引文件
  '.smi', // SAMI字幕
  '.srt', // SubRip字幕
  '.ssa', // 子站Alpha字幕
  '.sst', // 字幕文件
  '.sub', // 字幕文件
];

/** 文档文件后缀 */
export const DOCUMENT_SUFFIXES = [
  '.azw3', // Kindle电子书
  '.csv', // 逗号分隔值
  '.doc', // Word文档
  '.docx', // Word文档(新版)
  '.epub', // 电子出版物
  '.key', // Keynote演示文稿
  '.mobi', // Mobipocket电子书
  '.numbers', // Numbers电子表格
  '.pages', // Pages文档
  '.pdf', // 便携式文档格式
  '.ppt', // PowerPoint演示文稿
  '.pptx', // PowerPoint演示文稿(新版)
  '.txt', // 纯文本文件
  '.xsl', // Excel电子表格
  '.xslx', // Excel电子表格(新版)
];
