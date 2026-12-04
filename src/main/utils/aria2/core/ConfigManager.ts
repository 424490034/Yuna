import { app } from 'electron';
import is from 'electron-is';
import Store from 'electron-store';
import { createRpcSecret } from '../advanced/rpcSecret';

import {
  getConfigBasePath,
  getDhtPath,
  getMaxConnectionPerServer,
  getUserDownloadsPath,
} from '../utils/index';
import {
  APP_RUN_MODE,
  APP_THEME,
  EMPTY_STRING,
  ENGINE_RPC_PORT,
  IP_VERSION,
  NGOSANG_TRACKERS_BEST_IP_URL_CDN,
  NGOSANG_TRACKERS_BEST_URL_CDN,
  XIU2_TRACKERS_BEST_URL_CDN,
  XIU2_TRACKERS_HTTP_URL_CDN,
} from '../shared/constants';
import { CHROME_UA } from '../configs/ua';
import { normalizePersistenceSettings } from '../engine/persistence';
import { separateConfig } from '../utils';
import { reduceTrackerString } from '../utils/tracker';
import {
  DEFAULT_SPEED_LIMIT_SETTINGS,
  migrateLegacySpeedLimitSettings,
  normalizeSpeedLimitSettings,
  type SpeedLimitSettings,
} from '../speedLimit';
import {
  DEFAULT_PROXY_SETTINGS,
  migrateLegacyProxySettings,
  normalizeProxySettings,
  needsProxyMigration,
  type ProxySettings,
} from '../proxy';
import {
  Aria2SettingsService,
  DEFAULT_GEOIP_SETTINGS,
  DEFAULT_NAT_SETTINGS,
  CURRENT_ARIA2_SETTINGS_VERSION,
  type Aria2SettingsMeta,
  type GeoIpSettings,
  type NatSettings,
} from '../settings';
import {
  DEFAULT_APP_SETTINGS,
  OPEN_AT_LOGIN_ARGS,
  isCloseAction,
  isTrayTheme,
  type CloseAction,
} from '../../appSettings/config';

/**
 * Aria2系统配置类型定义
 * 包含所有直接传递给Aria2引擎的配置项，这些配置会影响下载行为和网络设置
 */
export type SystemConfig = {
  /** 全局代理服务器地址 */
  'all-proxy': string;
  /** 是否允许覆盖已存在的文件 */
  'allow-overwrite': boolean;
  /** 自动文件重命名，避免文件名冲突 */
  'auto-file-renaming': boolean;
  /** 是否启用异步DNS解析 */
  'async-dns': boolean;
  /** BT排除的tracker列表 */
  'bt-exclude-tracker': string;
  /** 强制BT加密 */
  'bt-force-encryption': boolean;
  /** 加载已保存的BT元数据 */
  'bt-load-saved-metadata': boolean;
  /** 保存BT元数据到文件 */
  'bt-save-metadata': boolean;
  /** BT tracker服务器列表 */
  'bt-tracker': string;
  /** 是否继续未完成的下载 */
  continue: boolean;
  /** DHT IPv4文件路径 */
  'dht-file-path': string;
  /** DHT IPv6文件路径 */
  'dht-file-path6': string;
  /** DHT监听端口 */
  'dht-listen-port': number;
  /** 下载目录 */
  dir: string;
  /** 启用DHT IPv6 */
  'enable-dht6': boolean;
  /** 跟随Metalink文件 */
  'follow-metalink': boolean;
  /** 跟随种子文件 */
  'follow-torrent': boolean;
  /** BT监听端口 */
  'listen-port': number;
  /** 最大并发下载数 */
  'max-concurrent-downloads': number;
  /** 每个服务器的最大连接数 */
  'max-connection-per-server': number;
  /** 单个任务最大下载速度限制(KB/s) */
  'max-download-limit': number;
  /** 全局最大下载速度限制(KB/s) */
  'max-overall-download-limit': number;
  /** 全局最大上传速度限制(KB/s) */
  'max-overall-upload-limit': number;
  /** 不使用代理的地址列表 */
  'no-proxy': string;
  /** 暂停元数据下载 */
  'pause-metadata': boolean;
  /** 启动时暂停所有任务 */
  pause: boolean;
  /** 允许任意来源访问RPC */
  'rpc-allow-origin-all': boolean;
  /** RPC监听所有网卡 */
  'rpc-listen-all': boolean;
  /** RPC监听端口 */
  'rpc-listen-port': number;
  /** RPC访问密钥 */
  'rpc-secret': string;
  /** 校验HTTPS证书 */
  'check-certificate': boolean;
  /** 种子分享率，达到后停止上传 */
  'seed-ratio': number;
  /** 种子分享时间(分钟)，达到后停止上传 */
  'seed-time': number;
  /** 单个文件的分片数量 */
  split: number;
  /** HTTP用户代理字符串 */
  'user-agent': string;
};

/**
 * 用户配置类型定义
 * 包含应用程序界面、行为和用户偏好相关的配置项
 */
export type UserConfig = {
  /** 自动检查更新 */
  'auto-check-update': boolean;
  /** 自动检测系统代理（支持v2rayN等工具） */
  'auto-detect-proxy': boolean;
  /** 自动隐藏窗口 */
  'auto-hide-window': boolean;
  /** 自动同步tracker列表 */
  'auto-sync-tracker': boolean;
  /** Tracker 自动同步间隔（小时） */
  'tracker-sync-interval-hours': number;
  /** 启用限速计划 */
  'speed-schedule-enable': boolean;
  /** 限速计划开始时间 HH:mm */
  'speed-schedule-start': string;
  /** 限速计划结束时间 HH:mm */
  'speed-schedule-end': string;
  /** 限速计划下载限速（字节/秒） */
  'speed-schedule-download-limit': number;
  /** 限速计划上传限速（字节/秒） */
  'speed-schedule-upload-limit': number;
  /** 启用UPnP端口映射 */
  'enable-upnp': boolean;
  /** 引擎每个服务器的最大连接数 */
  'engine-max-connection-per-server': number;
  /** 引擎是否启用 sqlite3 持久化 */
  'engine-sqlite3-persistence': boolean;
  /** 引擎 sqlite3 数据库路径 */
  'engine-sqlite3-db-path': string;
  /** 引擎 sqlite3 历史记录上限 */
  'engine-sqlite3-history-limit': number;
  /** 引擎文本会话保存间隔（秒） */
  'engine-session-save-interval': number;
  /** 删除任务文件的方式 */
  'file-deletion-mode': 'trash' | 'permanent';
  /** 减少动画 */
  'reduce-motion': boolean;
  /** 速度特效 */
  'speed-effect': boolean;
  /** 日期显示模式 */
  'date-display': 'absolute' | 'relative';
  /** 字节单位制 */
  'byte-units': 'binary' | 'decimal';
  /** 强调色 */
  'accent-color': 'blue' | 'teal' | 'violet' | 'amber' | 'rose';
  /** 收藏的目录列表 */
  'favorite-directories': string[];
  /** 隐藏应用菜单栏 */
  'hide-app-menu': boolean;
  /** 历史目录列表 */
  'history-directories': string[];
  /** 保持做种状态 */
  'keep-seeding': boolean;
  /** 保持窗口状态 */
  'keep-window-state': boolean;
  /** 上次检查更新的时间戳 */
  'last-check-update-time': number;
  /** 上次同步tracker的时间戳 */
  'last-sync-tracker-time': number;
  /** 应用语言设置 */
  locale: string;
  /** 日志级别 */
  'log-level': string;
  /** 新任务时显示下载页面 */
  'new-task-show-downloading': boolean;
  /** 删除任务前不显示确认对话框 */
  'no-confirm-before-delete-task': boolean;
  /** 点击关闭按钮的行为 */
  'close-action': CloseAction;
  /** 退出前确认 */
  'confirm-before-exit': boolean;
  /** 启用硬件加速 */
  'hardware-acceleration': boolean;
  /** 开机自启动 */
  'open-at-login': boolean;
  /** 查询节点地理位置 */
  'peer-geo-enable': boolean;
  /** 支持的协议配置 */
  protocols: { magnet: boolean; thunder: boolean };
  /** 代理配置 */
  proxy: ProxySettings;
  /** 双档限速与自适应设置域 */
  'speed-limit': SpeedLimitSettings;
  /** 应用启动时恢复所有任务 */
  'resume-all-when-app-launched': boolean;
  /** 运行模式 */
  'run-mode': number;
  /** 启动时最小化 */
  'start-minimized': boolean;
  /** 显示进度条 */
  'show-progress-bar': boolean;
  /** 任务通知 */
  'task-notification': boolean;
  /** 站内完成通知 */
  'notify-in-app-on-complete': boolean;
  /** 站内失败通知 */
  'notify-in-app-on-error': boolean;
  /** 系统接收通知 */
  'notify-on-add': boolean;
  /** 系统开始通知 */
  'notify-on-start': boolean;
  /** 系统完成通知 */
  'notify-on-complete': boolean;
  /** 系统失败通知 */
  'notify-on-error': boolean;
  /** 桌面通知静默时段开关 */
  'notification-quiet-hours-enabled': boolean;
  /** 桌面通知静默开始时间（HH:mm） */
  'notification-quiet-hours-start': string;
  /** 桌面通知静默结束时间（HH:mm） */
  'notification-quiet-hours-end': string;
  /** 通知徽标样式 */
  'notification-badge-style': 'count' | 'dot' | 'hidden';
  /** 应用主题 */
  theme: string;
  /** tracker源地址列表 */
  'tracker-source': string[];
  /** 托盘图标主题 */
  'tray-theme': string;
  /** 托盘显示速度计 */
  'tray-speedometer': boolean;
  /** 更新通道 */
  'update-channel': string;
  /** 窗口状态信息 */
  'window-state': Record<string, unknown>;
  /** 设置域版本元数据 */
  settings: Aria2SettingsMeta;
  /** NAT 设置域 */
  nat: NatSettings;
  /** GeoIP 设置域 */
  geoip: GeoIpSettings;
};

/**
 * 配置管理器
 * 负责管理Aria2的系统配置和用户配置，使用electron-store进行持久化存储
 * 系统配置直接影响Aria2引擎行为，用户配置影响应用界面和用户体验
 */
export default class ConfigManager {
  /** 系统配置存储实例 */
  systemConfig: Store<SystemConfig>;
  /** 用户配置存储实例 */
  userConfig: Store<UserConfig>;
  /** 用户配置默认值 */
  userConfigDefaults: UserConfig;

  constructor() {
    this.systemConfig = {} as Store<SystemConfig>;
    this.userConfig = {} as Store<UserConfig>;
    this.userConfigDefaults = {} as UserConfig;

    this.init();
  }

  /**
   * 初始化配置管理器
   * 按顺序初始化用户配置和系统配置
   */
  init() {
    this.initUserConfig();
    this.initSystemConfig();
  }

  /**
   * 初始化系统配置
   * Aria2配置优先级: system.json > built-in aria2.conf
   * 参考: https://aria2.github.io/manual/en/html/aria2c.html
   */
  initSystemConfig() {
    // 创建系统配置存储实例，使用默认配置值
    this.systemConfig = new Store<SystemConfig>({
      name: 'yuan-system', // 配置文件名
      cwd: getConfigBasePath(), // 配置文件存储目录
      /* eslint-disable quote-props */
      defaults: {
        'all-proxy': EMPTY_STRING, // 全局代理
        'allow-overwrite': false, // 不允许覆盖文件
        'auto-file-renaming': true, // 自动重命名文件
        'async-dns': true, // 默认使用异步DNS，失败时回退系统解析
        'bt-exclude-tracker': EMPTY_STRING, // BT排除tracker
        'bt-force-encryption': false, // 不强制BT加密
        'bt-load-saved-metadata': true, // 加载保存的元数据
        'bt-save-metadata': true, // 保存元数据
        'bt-tracker': EMPTY_STRING, // BT tracker列表
        'check-certificate': true, // 校验HTTPS证书，防止中间人替换下载内容
        continue: true, // 继续下载
        'dht-file-path': getDhtPath(IP_VERSION.V4), // DHT IPv4文件路径
        'dht-file-path6': getDhtPath(IP_VERSION.V6), // DHT IPv6文件路径
        'dht-listen-port': 26701, // DHT监听端口
        dir: getUserDownloadsPath(), // 默认下载目录
        'enable-dht6': true, // 启用DHT IPv6
        'follow-metalink': true, // 跟随Metalink
        'follow-torrent': true, // 跟随种子文件
        'listen-port': 21301, // BT监听端口
        'max-concurrent-downloads': 5, // 最大并发下载数
        'max-connection-per-server': getMaxConnectionPerServer(), // 每服务器最大连接数
        'max-download-limit': 0, // 单任务下载限速(0=无限制)
        'max-overall-download-limit': 0, // 全局下载限速(0=无限制)
        'max-overall-upload-limit': 0, // 全局上传限速(0=无限制)
        'no-proxy': EMPTY_STRING, // 不使用代理的地址
        'pause-metadata': false, // 不暂停元数据下载
        pause: true, // 启动时暂停任务
        'rpc-listen-port': ENGINE_RPC_PORT, // RPC监听端口
        'rpc-listen-all': false, // 仅监听本机回环，避免局域网控制引擎
        'rpc-allow-origin-all': false, // 拒绝任意来源跨域读取RPC响应
        'rpc-secret': createRpcSecret(), // RPC访问密钥，首次启动随机生成
        'seed-ratio': 2, // 种子分享率
        'seed-time': 2880, // 种子分享时间(48小时)
        split: getMaxConnectionPerServer(), // 文件分片数
        'user-agent': CHROME_UA, // HTTP用户代理
      },
      /* eslint-enable quote-props */
    });
    // 修复和验证系统配置
    this.fixSystemConfig();
  }

  /**
   * 初始化用户配置
   * 设置用户界面和行为相关的配置项
   */
  initUserConfig() {
    // 用户配置默认值
    const defaults: UserConfig = {
      /* eslint-disable quote-props */
      'auto-check-update': is.macOS(), // 自动检查更新(macOS默认开启)
      'auto-detect-proxy': true, // 自动检测系统代理（默认开启）
      'auto-hide-window': false, // 不自动隐藏窗口
      'auto-sync-tracker': true, // 自动同步tracker列表
      'tracker-sync-interval-hours': 12, // Tracker 默认每 12 小时同步
      'speed-schedule-enable': false, // 默认不启用限速计划
      'speed-schedule-start': '00:00', // 限速计划开始时间
      'speed-schedule-end': '07:00', // 限速计划结束时间
      'speed-schedule-download-limit': 0, // 计划下载限速(0=不限速)
      'speed-schedule-upload-limit': 0, // 计划上传限速(0=不限速)
      'enable-upnp': true, // 启用UPnP端口映射
      'engine-max-connection-per-server': getMaxConnectionPerServer(), // 引擎每服务器最大连接数
      'engine-sqlite3-persistence': true, // 支持时默认启用 sqlite3 持久化
      'engine-sqlite3-db-path': EMPTY_STRING, // sqlite3 数据库路径，空表示默认路径
      'engine-sqlite3-history-limit': -1, // sqlite3 历史记录上限，-1 表示不限制
      'engine-session-save-interval': 15, // 文本会话保存间隔（秒）
      'file-deletion-mode': 'trash', // 删除任务文件时优先移入回收站
      'reduce-motion': false, // 默认保留动画
      'speed-effect': false, // 默认关闭速度特效
      'date-display': 'absolute', // 默认显示绝对日期时间
      'byte-units': 'binary', // 默认使用二进制字节单位
      'accent-color': 'blue', // 默认蓝色强调色
      'favorite-directories': [], // 收藏目录列表
      'hide-app-menu': is.windows() || is.linux(), // 隐藏应用菜单(Windows/Linux默认隐藏)
      'history-directories': [], // 历史目录列表
      'keep-seeding': false, // 不保持做种状态
      'keep-window-state': false, // 不保持窗口状态
      'last-check-update-time': 0, // 上次检查更新时间戳
      'last-sync-tracker-time': 0, // 上次同步tracker时间戳
      locale: app.getLocale(), // 应用语言(系统默认)
      'log-level': 'warn', // 日志级别
      'new-task-show-downloading': true, // 新任务时显示下载页面
      'no-confirm-before-delete-task': false, // 删除任务前显示确认对话框
      'close-action': 'quit', // 关闭按钮默认退出应用
      'confirm-before-exit': false, // 默认退出前不确认
      'hardware-acceleration': true, // 默认启用硬件加速
      'open-at-login': false, // 不开机自启动
      'peer-geo-enable': false, // 默认不查询节点地理位置
      protocols: { magnet: true, thunder: false }, // 支持的协议(磁力链接默认开启)
      proxy: {
        ...DEFAULT_PROXY_SETTINGS,
        scopes: { ...DEFAULT_PROXY_SETTINGS.scopes },
      }, // 代理设置域
      'speed-limit': normalizeSpeedLimitSettings(
        DEFAULT_SPEED_LIMIT_SETTINGS,
      ), // 双档限速设置域
      'resume-all-when-app-launched': false, // 启动时不恢复所有任务
      'run-mode': APP_RUN_MODE.STANDARD, // 标准运行模式
      'start-minimized': false, // 默认正常显示主窗口
      'show-progress-bar': true, // 显示进度条
      'task-notification': true, // 启用任务通知
      'notify-in-app-on-complete': true, // 站内完成通知
      'notify-in-app-on-error': true, // 站内失败通知
      'notify-on-add': true, // 系统接收通知
      'notify-on-start': true, // 系统开始通知
      'notify-on-complete': true, // 系统完成通知
      'notify-on-error': true, // 系统失败通知
      'notification-quiet-hours-enabled': false, // 默认不启用桌面静默时段
      'notification-quiet-hours-start': '23:00', // 静默开始时间
      'notification-quiet-hours-end': '07:00', // 静默结束时间
      'notification-badge-style': 'count', // 通知徽标显示计数
      theme: APP_THEME.AUTO, // 自动主题
      'tracker-source': [
        NGOSANG_TRACKERS_BEST_IP_URL_CDN, // 主要tracker源（IP列表）
        NGOSANG_TRACKERS_BEST_URL_CDN, // 备用tracker源
        XIU2_TRACKERS_HTTP_URL_CDN, // HTTP-only（适合受限网络）
        XIU2_TRACKERS_BEST_URL_CDN, // 其他高质量源
      ],
      'tray-theme': APP_THEME.AUTO, // 托盘图标自动主题
      'tray-speedometer': is.macOS(), // 托盘速度计(macOS默认开启)
      'update-channel': 'latest', // 最新更新通道
      'window-state': {}, // 窗口状态信息
      settings: { version: CURRENT_ARIA2_SETTINGS_VERSION }, // 设置域版本
      nat: { ...DEFAULT_NAT_SETTINGS, stunServers: [...DEFAULT_NAT_SETTINGS.stunServers] }, // NAT 设置域
      geoip: { ...DEFAULT_GEOIP_SETTINGS }, // GeoIP 设置域
      /* eslint-enable quote-props */
    };
    this.userConfigDefaults = defaults;
    // 创建用户配置存储实例，使用默认配置值
    this.userConfig = new Store<UserConfig>({
      name: 'yuan-user', // 配置文件名
      cwd: getConfigBasePath(), // 配置文件存储目录
      // Schema need electron-store upgrade to 3.x.x,
      // but it will cause the application build to fail.
      // schema: {
      //   theme: {
      //     type: 'string',
      //     enum: ['auto', 'light', 'dark']
      //   }
      // },
      defaults,
    });
    // 修复和验证用户配置
    this.fixUserConfig();
  }

  /**
   * 修复系统配置
   * 清理无效配置项，应用代理设置，修复Windows长命令行问题
   */
  fixSystemConfig() {
    // 移除aria2c无法识别的配置选项
    const { others } = separateConfig(this.systemConfig.store);
    if (others && Object.keys(others).length > 0) {
      Object.keys(others).forEach((key) => {
        this.systemConfig.delete(key as keyof SystemConfig);
      });
    }

    // 强制收紧RPC暴露面，覆盖历史配置，避免局域网或网页直接控制引擎
    this.setSystemConfig('rpc-listen-all', false);
    this.setSystemConfig('rpc-allow-origin-all', false);
    // 强制开启HTTPS证书校验，升级后不再允许静默降级
    this.setSystemConfig('check-certificate', true);
    // 历史配置可能为空密钥，缺失或为空时重新生成并持久化
    const secret = this.getSystemConfig('rpc-secret') as string;
    if (!secret || secret.trim().length === 0) {
      this.setSystemConfig('rpc-secret', createRpcSecret());
    }

    // 代理由 Aria2Application 在引擎启动前统一解析，这里清除历史残留
    this.setSystemConfig('all-proxy', EMPTY_STRING);
    this.setSystemConfig('no-proxy', EMPTY_STRING);

    // 修复Windows下spawn ENAMETOOLONG错误
    // 通过减少tracker字符串长度来避免命令行参数过长
    const tracker = reduceTrackerString(
      this.systemConfig.get('bt-tracker') as string,
    );
    this.setSystemConfig('bt-tracker', tracker);
  }

  /**
   * 修复用户配置
   * 同步开机自启动状态，确保tracker源配置完整
   */
  fixUserConfig() {
    // 修复开机自启动配置值
    // 当用户通过系统启动管理删除自启动项时，同步配置状态
    const openAtLogin = app.getLoginItemSettings({
      args: OPEN_AT_LOGIN_ARGS,
    }).openAtLogin;
    if (this.getUserConfig('open-at-login') !== openAtLogin) {
      this.setUserConfig('open-at-login', openAtLogin);
    }

    // 确保tracker源配置不为空
    // 如果用户清空了tracker源，恢复默认配置
    if ((this.getUserConfig('tracker-source') as string[]).length === 0) {
      this.setUserConfig('tracker-source', [
        NGOSANG_TRACKERS_BEST_IP_URL_CDN,
        NGOSANG_TRACKERS_BEST_URL_CDN,
        XIU2_TRACKERS_HTTP_URL_CDN,
        XIU2_TRACKERS_BEST_URL_CDN,
      ]);
    }

    // 修复非法文件删除方式，默认使用回收站
    const deletionMode = this.getUserConfig('file-deletion-mode');
    if (deletionMode !== 'trash' && deletionMode !== 'permanent') {
      this.setUserConfig('file-deletion-mode', 'trash');
    }

    // 修复非法通知徽标样式
    const badgeStyle = this.getUserConfig('notification-badge-style');
    if (!['count', 'dot', 'hidden'].includes(String(badgeStyle))) {
      this.setUserConfig('notification-badge-style', 'count');
    }

    // 修复宿主应用启动与关闭设置
    const closeAction = this.getUserConfig('close-action');
    if (!isCloseAction(closeAction)) {
      this.setUserConfig('close-action', DEFAULT_APP_SETTINGS.closeAction);
    }
    const trayTheme = this.getUserConfig('tray-theme');
    if (!isTrayTheme(trayTheme)) {
      this.setUserConfig('tray-theme', DEFAULT_APP_SETTINGS.trayTheme);
    }
    (
      [
        ['start-minimized', DEFAULT_APP_SETTINGS.startMinimized],
        ['confirm-before-exit', DEFAULT_APP_SETTINGS.confirmBeforeExit],
        ['hardware-acceleration', DEFAULT_APP_SETTINGS.hardwareAcceleration],
      ] as Array<[keyof UserConfig, boolean]>
    ).forEach(([key, fallback]) => {
      if (typeof this.getUserConfig(key) !== 'boolean') {
        this.setUserConfig(key, fallback);
      }
    });

    // 修复速度特效开关
    if (typeof this.getUserConfig('speed-effect') !== 'boolean') {
      this.setUserConfig('speed-effect', false);
    }

    // 修复非法日期显示模式
    const dateDisplay = this.getUserConfig('date-display');
    if (dateDisplay !== 'absolute' && dateDisplay !== 'relative') {
      this.setUserConfig('date-display', 'absolute');
    }

    // 修复非法字节单位制
    const byteUnits = this.getUserConfig('byte-units');
    if (byteUnits !== 'binary' && byteUnits !== 'decimal') {
      this.setUserConfig('byte-units', 'binary');
    }

    // 修复非法强调色
    const accentColor = this.getUserConfig('accent-color');
    if (
      !['blue', 'teal', 'violet', 'amber', 'rose'].includes(
        String(accentColor),
      )
    ) {
      this.setUserConfig('accent-color', 'blue');
    }

    // 修复引擎持久化设置，保证启动参数构建不会收到非法值
    const persistence = normalizePersistenceSettings({
      sqlite3Persistence: this.getUserConfig(
        'engine-sqlite3-persistence',
        true,
      ) as boolean,
      sqlite3DbPath: this.getUserConfig(
        'engine-sqlite3-db-path',
        EMPTY_STRING,
      ) as string,
      sqlite3HistoryLimit: this.getUserConfig(
        'engine-sqlite3-history-limit',
        -1,
      ) as number,
      sessionSaveInterval: this.getUserConfig(
        'engine-session-save-interval',
        15,
      ) as number,
    });
    if (
      persistence.sqlite3Persistence !==
      this.getUserConfig('engine-sqlite3-persistence', true)
    ) {
      this.setUserConfig(
        'engine-sqlite3-persistence',
        persistence.sqlite3Persistence,
      );
    }
    if (
      persistence.sqlite3DbPath !==
      this.getUserConfig('engine-sqlite3-db-path', EMPTY_STRING)
    ) {
      this.setUserConfig('engine-sqlite3-db-path', persistence.sqlite3DbPath);
    }
    if (
      persistence.sqlite3HistoryLimit !==
      this.getUserConfig('engine-sqlite3-history-limit', -1)
    ) {
      this.setUserConfig(
        'engine-sqlite3-history-limit',
        persistence.sqlite3HistoryLimit,
      );
    }
    if (
      persistence.sessionSaveInterval !==
      this.getUserConfig('engine-session-save-interval', 15)
    ) {
      this.setUserConfig(
        'engine-session-save-interval',
        persistence.sessionSaveInterval,
      );
    }

    // 修复非法 Tracker 同步间隔
    const trackerHours = Number(
      this.getUserConfig('tracker-sync-interval-hours', 12),
    );
    if (!Number.isFinite(trackerHours) || trackerHours < 1 || trackerHours > 168) {
      this.setUserConfig('tracker-sync-interval-hours', 12);
    }

    // 修复非法限速计划时间
    const clockPattern = /^([01]\d|2[0-3]):([0-5]\d)$/;
    if (!clockPattern.test(String(this.getUserConfig('speed-schedule-start', '')))) {
      this.setUserConfig('speed-schedule-start', '00:00');
    }
    if (!clockPattern.test(String(this.getUserConfig('speed-schedule-end', '')))) {
      this.setUserConfig('speed-schedule-end', '07:00');
    }
    // 修正桌面通知静默时段的时间格式，避免非法值导致静默永不生效
    if (
      !clockPattern.test(
        String(this.getUserConfig('notification-quiet-hours-start', '')),
      )
    ) {
      this.setUserConfig('notification-quiet-hours-start', '23:00');
    }
    if (
      !clockPattern.test(
        String(this.getUserConfig('notification-quiet-hours-end', '')),
      )
    ) {
      this.setUserConfig('notification-quiet-hours-end', '07:00');
    }

    // 修复非法限速计划数值
    const scheduleDown = Number(
      this.getUserConfig('speed-schedule-download-limit', 0),
    );
    if (!Number.isFinite(scheduleDown) || scheduleDown < 0) {
      this.setUserConfig('speed-schedule-download-limit', 0);
    }
    const scheduleUp = Number(
      this.getUserConfig('speed-schedule-upload-limit', 0),
    );
    if (!Number.isFinite(scheduleUp) || scheduleUp < 0) {
      this.setUserConfig('speed-schedule-upload-limit', 0);
    }

    this.fixSpeedLimitConfig();
    this.fixProxyConfig();

    // 迁移设置域并同步旧版扁平键，确保历史配置平滑升级
    new Aria2SettingsService({
      getUserConfig: (key, defaultValue) =>
        this.getUserConfig(key, defaultValue),
      setUserConfig: (key, value) => this.setUserConfig(key, value),
    }).ensureMigrated();
  }

  /**
   * 修复限速设置域
   * 首次升级时从旧版限速计划键迁移
   */
  private fixSpeedLimitConfig(): void {
    const current = this.getUserConfig('speed-limit');
    const normalized = normalizeSpeedLimitSettings(current);
    const legacyEnabled = Boolean(
      this.getUserConfig('speed-schedule-enable', false),
    );
    const shouldMigrate =
      legacyEnabled &&
      normalized.turtle === 'off' &&
      !normalized.auto.schedule.enabled;
    const next = shouldMigrate
      ? migrateLegacySpeedLimitSettings({
          enable: legacyEnabled,
          start: this.getUserConfig('speed-schedule-start', '00:00'),
          end: this.getUserConfig('speed-schedule-end', '07:00'),
          downloadLimit: this.getUserConfig(
            'speed-schedule-download-limit',
            0,
          ),
          uploadLimit: this.getUserConfig(
            'speed-schedule-upload-limit',
            0,
          ),
        })
      : normalized;
    if (JSON.stringify(next) !== JSON.stringify(current)) {
      this.setUserConfig('speed-limit', next);
    }
  }

  /**
   * 修复代理设置域
   * 旧版扁平代理配置自动迁移为作用域模型
   */
  private fixProxyConfig(): void {
    const current = this.getUserConfig('proxy');
    const next = needsProxyMigration(current)
      ? migrateLegacyProxySettings(
          current && typeof current === 'object'
            ? (current as Record<string, unknown>)
            : {},
        )
      : normalizeProxySettings(current);
    if (JSON.stringify(next) !== JSON.stringify(current)) {
      this.setUserConfig('proxy', next);
    }
  }

  /**
   * 获取系统配置
   * @param key 配置键名，不传则返回所有配置
   * @param defaultValue 默认值
   * @returns 配置值或所有配置对象
   */
  getSystemConfig(key?: string, defaultValue?: string) {
    if (typeof key === 'undefined' && typeof defaultValue === 'undefined') {
      return this.systemConfig.store;
    }

    return this.systemConfig.get(key as string, defaultValue);
  }

  /**
   * 获取用户配置
   * @param key 配置键名，不传则返回所有配置
   * @param defaultValue 默认值
   * @returns 配置值或所有配置对象
   */
  getUserConfig<T>(key?: string, defaultValue?: T) {
    if (typeof key === 'undefined' && typeof defaultValue === 'undefined') {
      return this.userConfig.store;
    }

    return this.userConfig.get(key as string, defaultValue);
  }

  /**
   * 获取应用语言设置
   * @returns 语言代码
   */
  getLocale() {
    return this.getUserConfig('locale') || app.getLocale();
  }

  /**
   * 获取合并默认值后的用户配置
   * @returns 完整用户配置
   */
  getUserConfigWithDefaults(): UserConfig {
    return {
      ...this.userConfigDefaults,
      ...this.userConfig.store,
    };
  }

  /**
   * 重新生成并持久化 RPC 访问密钥
   * 仅返回给调用方使用，禁止写入日志
   * @returns 新生成的密钥
   */
  regenerateRpcSecret(): string {
    const secret = createRpcSecret();
    this.setSystemConfig('rpc-secret', secret);
    return secret;
  }

  /**
   * 设置系统配置
   * @param args 配置参数，支持单个键值对或配置对象
   */
  setSystemConfig<T>(...args: [string, T] | [Partial<T>]) {
    this.systemConfig.set(...(args as [string, T]));
  }

  /**
   * 设置用户配置
   * @param args 配置参数，支持单个键值对或配置对象
   */
  setUserConfig<T>(...args: [string, T] | [Partial<T>]) {
    this.userConfig.set(...(args as [string, T]));
  }

  /**
   * 重置所有配置
   * 清空系统配置和用户配置，恢复默认值
   */
  reset() {
    this.systemConfig.clear();
    this.userConfig.clear();
  }
}
