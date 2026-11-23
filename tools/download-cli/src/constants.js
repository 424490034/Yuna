// CLI 名称与版本
export const CLI_NAME = 'yuna-download';
export const CLI_VERSION = '1.0.0';

// 默认只连接本机回环地址
export const DEFAULT_HOST = '127.0.0.1';
// 应用生产/开发模式下的 nodeServer 默认端口
export const DEFAULT_PORTS = [14520, 13114];
// Headless 服务默认端口
export const DEFAULT_REMOTE_PORTS = [17800];
// 请求默认超时时间
export const DEFAULT_TIMEOUT_MS = 15000;
// watch 默认轮询间隔
export const DEFAULT_WATCH_INTERVAL_MS = 1000;

// 用户配置文件名称
export const CONFIG_FILE_NAME = '.yuna-download-cli.json';
// 应用侧约定 endpoint 文件相对 userData 的路径
export const ENDPOINT_FILE_RELATIVE = ['aria2', 'cli-endpoint.json'];
// 调试模式就绪文件相对项目根目录的路径
export const DEBUG_READY_RELATIVE = ['node_modules', '.cache', 'yuna-debug', 'ready.json'];

// 支持的环境变量
export const ENV = {
  host: 'YUNA_DOWNLOAD_HOST',
  port: 'YUNA_DOWNLOAD_PORT',
  token: 'YUNA_DOWNLOAD_TOKEN',
  config: 'YUNA_DOWNLOAD_CONFIG',
  endpointFile: 'YUNA_DOWNLOAD_ENDPOINT_FILE',
  timeout: 'YUNA_DOWNLOAD_TIMEOUT',
  protocol: 'YUNA_DOWNLOAD_PROTOCOL',
  userData: 'YUNA_USER_DATA',
};

// 复用的 nodeServer aria2 路由（全部为 POST）
export const ROUTES = {
  addUri: '/aria2/task/add/uri',
  addTorrent: '/aria2/task/add/torrent',
  activeList: '/aria2/task/active/list',
  waitingList: '/aria2/task/waiting/list',
  stoppedList: '/aria2/task/stopped/list',
  status: '/aria2/task/status',
  pause: '/aria2/task/pause',
  resume: '/aria2/task/resume',
  remove: '/aria2/task/remove',
};

// 管理员配对管理路由（Headless /api）
export const PAIR_ROUTES = {
  pending: '/auth/pair/pending',
  approve: '/auth/pair/approve',
};

// 应用支持的去重策略
export const DUPLICATE_POLICIES = ['reuse', 'create-copy', 'use-existing'];
// list 命令支持的状态过滤
export const LIST_STATUSES = ['all', 'active', 'waiting', 'stopped'];

// 请求 User-Agent
export const USER_AGENT = `yuna-download-cli/${CLI_VERSION}`;
