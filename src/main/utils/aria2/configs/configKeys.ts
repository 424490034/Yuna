/**
 * 用户配置键列表
 * 这些配置项影响应用界面和用户体验，不直接传递给Aria2引擎
 */
const userKeys = [
  'accent-color', // 强调色
  'auto-check-update', // 自动检查更新
  'auto-detect-proxy', // 自动检测系统代理
  'auto-hide-window', // 自动隐藏窗口
  'auto-sync-tracker', // 自动同步tracker
  'byte-units', // 字节单位制
  'close-action', // 关闭按钮行为
  'confirm-before-exit', // 退出前确认
  'cookie', // Cookie设置
  'enable-upnp', // 启用UPnP端口映射
  'hardware-acceleration', // 启用硬件加速
  'engine-bin-path', // 引擎二进制文件路径
  'engine-max-connection-per-server', // 引擎每服务器最大连接数
  'engine-sqlite3-persistence', // 引擎 sqlite3 持久化开关
  'engine-sqlite3-db-path', // 引擎 sqlite3 数据库路径
  'engine-sqlite3-history-limit', // 引擎 sqlite3 历史记录上限
  'engine-session-save-interval', // 引擎文本会话保存间隔
  'favorite-directories', // 收藏的目录列表
  'hide-app-menu', // 隐藏应用菜单
  'history-directories', // 历史目录列表
  'keep-seeding', // 保持做种
  'keep-window-state', // 保持窗口状态
  'last-check-update-time', // 上次检查更新时间
  'last-sync-tracker-time', // 上次同步tracker时间
  'locale', // 语言设置
  'log-level', // 日志级别
  'new-task-show-downloading', // 新任务显示下载中
  'no-confirm-before-delete-task', // 删除任务前不确认
  'open-at-login', // 开机启动
  'peer-geo-enable', // 查询节点地理位置
  'protocols', // 协议设置
  'proxy', // 代理设置
  'reduce-motion', // 减少动画
  'speed-effect', // 速度特效
  'date-display', // 日期显示模式
  'resume-all-when-app-launched', // 应用启动时恢复所有任务
  'run-mode', // 运行模式
  'show-progress-bar', // 显示进度条
  'speed-schedule-enable', // 启用限速计划
  'speed-schedule-start', // 限速计划开始时间
  'speed-schedule-end', // 限速计划结束时间
  'speed-schedule-download-limit', // 限速计划下载限速
  'speed-schedule-upload-limit', // 限速计划上传限速
  'speed-limit', // 双档限速与自适应设置域
  'start-minimized', // 启动时最小化
  'task-notification', // 任务通知
  'notification-quiet-hours-enabled', // 桌面通知静默时段开关
  'notification-quiet-hours-start', // 桌面通知静默开始时间
  'notification-quiet-hours-end', // 桌面通知静默结束时间
  'theme', // 主题设置
  'tracker-source', // Tracker源
  'tray-speedometer', // 托盘速度计
  'tray-theme', // 托盘图标主题
  'nat', // NAT 设置域
  'geoip', // GeoIP 设置域
  'settings' // 设置域版本
]

/**
 * 系统配置键列表
 * 这些配置项直接传递给Aria2引擎，影响下载行为和网络设置
 */
const systemKeys = [
  'all-proxy-passwd', // 全局代理密码
  'all-proxy-user', // 全局代理用户名
  'all-proxy', // 全局代理服务器
  'allow-overwrite', // 允许覆盖文件
  'allow-piece-length-change', // 允许分片长度变更
  'always-resume', // 总是恢复下载
  'async-dns', // 异步DNS解析
  'auto-file-renaming', // 自动文件重命名
  'bt-enable-hook-after-hash-check', // BT哈希检查后启用钩子
  'bt-enable-lpd', // 启用BT本地对等发现
  'bt-exclude-tracker', // BT排除的tracker
  'bt-external-ip', // BT外部IP地址
  'bt-force-encryption', // 强制BT加密
  'bt-hash-check-seed', // BT哈希检查种子
  'bt-load-saved-metadata', // 加载保存的BT元数据
  'bt-max-peers', // BT最大对等数
  'bt-metadata-only', // 仅BT元数据
  'bt-min-crypto-level', // BT最小加密级别
  'bt-prioritize-piece', // BT分片优先级
  'bt-remove-unselected-file', // 移除未选择的BT文件
  'bt-request-peer-speed-limit', // BT请求对等速度限制
  'bt-require-crypto', // 要求BT加密
  'bt-save-metadata', // 保存BT元数据
  'bt-seed-unverified', // 做种未验证文件
  'bt-stop-timeout', // BT停止超时
  'bt-tracker-connect-timeout', // BT tracker连接超时
  'bt-tracker-interval', // BT tracker间隔
  'bt-tracker-timeout', // BT tracker超时
  'bt-tracker', // BT tracker列表
  'check-integrity', // 检查文件完整性
  'check-certificate', // 校验HTTPS证书
  'checksum', // 校验和
  'conditional-get', // 条件GET请求
  'connect-timeout', // 连接超时
  'content-disposition-default-utf8', // 内容处置默认UTF8
  'continue', // 继续下载
  'dht-entry-point', // DHT入口节点
  'dht-file-path', // DHT文件路径
  'dht-file-path6', // DHT IPv6文件路径
  'dht-listen-port', // DHT监听端口
  'dir', // 下载目录
  'disable-ipv6', // 禁用IPv6
  'disk-cache', // 磁盘缓存
  'dry-run', // 试运行模式
  'enable-dht', // 启用DHT
  'enable-dht6', // 启用DHT IPv6
  'enable-http-keep-alive', // 启用HTTP保持连接
  'enable-http-pipelining', // 启用HTTP管道
  'enable-mmap', // 启用内存映射
  'enable-peer-exchange', // 启用对等交换
  'file-allocation', // 文件分配方式
  'follow-metalink', // 跟随Metalink
  'follow-torrent', // 跟随种子文件
  'force-save', // 强制保存
  'force-sequential', // 强制顺序下载
  'ftp-passwd', // FTP密码
  'ftp-pasv', // FTP被动模式
  'ftp-proxy-passwd', // FTP代理密码
  'ftp-proxy-user', // FTP代理用户名
  'ftp-proxy', // FTP代理服务器
  'ftp-reuse-connection', // 重用FTP连接
  'ftp-type', // FTP类型
  'ftp-user', // FTP用户名
  'gid', // 任务组ID
  'hash-check-only', // 仅哈希检查
  'header', // HTTP请求头
  'http-accept-gzip', // HTTP接受GZIP压缩
  'http-auth-challenge', // HTTP认证挑战
  'http-no-cache', // HTTP禁用缓存
  'http-passwd', // HTTP密码
  'http-proxy-passwd', // HTTP代理密码
  'http-proxy-user', // HTTP代理用户名
  'http-proxy', // HTTP代理服务器
  'http-user', // HTTP用户名
  'https-proxy-passwd', // HTTPS代理密码
  'https-proxy-user', // HTTPS代理用户名
  'https-proxy', // HTTPS代理服务器
  'index-out', // 索引输出
  'keep-unfinished-download-result', // 保留未完成任务结果
  'listen-port', // BT监听端口
  'lowest-speed-limit', // 最低速度限制
  'max-concurrent-downloads', // 最大并发下载数
  'max-connection-per-server', // 每服务器最大连接数
  'max-download-limit', // 最大下载限制
  'max-download-result', // 最大保留结果数
  'max-file-not-found', // 最大文件未找到次数
  'max-mmap-limit', // 最大内存映射限制
  'max-overall-download-limit', // 全局最大下载限制
  'max-overall-upload-limit', // 全局最大上传限制
  'max-resume-failure-tries', // 最大恢复失败尝试次数
  'max-tries', // 最大尝试次数
  'max-upload-limit', // 最大上传限制
  'metalink-base-uri', // Metalink基础URI
  'metalink-enable-unique-protocol', // 启用Metalink唯一协议
  'metalink-language', // Metalink语言
  'metalink-location', // Metalink位置
  'metalink-os', // Metalink操作系统
  'metalink-preferred-protocol', // Metalink首选协议
  'metalink-version', // Metalink版本
  'min-split-size', // 最小分片大小
  'no-file-allocation-limit', // 无文件分配限制
  'no-netrc', // 不使用netrc文件
  'no-proxy', // 不使用代理的地址
  'no-want-digest-header', // 不需要摘要头
  'out', // 输出文件名
  'parameterized-uri', // 参数化URI
  'pause-metadata', // 暂停元数据
  'pause', // 暂停下载
  'peer-agent', // 对等节点客户端标识
  'peer-id-prefix', // 对等节点ID前缀
  'piece-length', // 分片长度
  'proxy-method', // 代理方法
  'realtime-chunk-checksum', // 实时块校验和
  'referer', // HTTP引用页
  'remote-time', // 远程时间
  'remove-control-file', // 移除控制文件
  'retry-wait', // 重试等待时间
  'reuse-uri', // 重用URI
  'rpc-listen-port', // RPC监听端口
  'rpc-listen-all', // RPC监听所有网卡
  'rpc-allow-origin-all', // 允许任意来源访问RPC
  'rpc-save-upload-metadata', // RPC保存上传元数据
  'rpc-secret', // RPC访问密钥
  'seed-ratio', // 做种比率
  'seed-time', // 做种时间
  'select-file', // 选择文件
  'split', // 分片数量
  'ssh-host-key-md', // SSH主机密钥MD5
  'stream-piece-selector', // 流分片选择器
  'timeout', // 超时时间
  'uri-selector', // URI选择器
  'use-head', // 使用HEAD请求
  'user-agent' // 用户代理
]

/**
 * 需要重启应用的配置键列表
 * 修改这些配置项后需要重启应用才能生效
 */
const needRestartKeys = [
  'dht-listen-port', // DHT监听端口
  'hide-app-menu', // 隐藏应用菜单
  'listen-port', // BT监听端口
  'rpc-listen-port', // RPC监听端口
  'rpc-secret' // RPC访问密钥
]

export {
  userKeys,
  systemKeys,
  needRestartKeys
}
