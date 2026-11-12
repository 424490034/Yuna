import type { LucideIcon } from 'lucide-react';
import {
  Download,
  Info,
  Network,
  Palette,
  Settings2,
  Share2,
  Wrench,
} from 'lucide-react';

/** 字段类型 */
export type SettingFieldType = 'text' | 'number' | 'switch' | 'select' | 'folder';

/** 设置字段 */
export interface SettingField {
  /** 写入键 */
  key: string;
  /** 阅读键 */
  readKey: string;
  /** 标签 */
  label: string;
  /** 说明 */
  desc?: string;
  /** 类型 */
  type: SettingFieldType;
  /** 来源 */
  source: 'system' | 'user';
  /** 选项 */
  options?: Array<{ label: string; value: string }>;
  /** 最小值 */
  min?: number;
  /** 最大值 */
  max?: number;
}

/** 字段分组 */
export interface SettingGroup {
  /** 分组标题 */
  title: string;
  /** 字段 */
  fields: SettingField[];
}

/** 设置卡片 */
export interface SettingCardDef {
  /** 卡片标识 */
  id: string;
  /** 标题 */
  title: string;
  /** 描述 */
  desc: string;
  /** 图标 */
  icon: LucideIcon;
  /** 分组 */
  groups: SettingGroup[];
}

/** 需要重启引擎的配置键 */
export const RESTART_KEYS = [
  'listen-port',
  'dht-listen-port',
  'rpc-listen-port',
  'rpc-secret',
  'keep-seeding',
];

/** 设置卡片定义 */
export const SETTING_CARDS: SettingCardDef[] = [
  {
    id: 'general',
    title: '通用',
    desc: '应用行为、通知与启动选项',
    icon: Settings2,
    groups: [
      {
        title: '行为',
        fields: [
          { key: 'auto-sync-tracker', readKey: 'auto-sync-tracker', label: '自动同步 Tracker', desc: '自动更新公共 BT Tracker 列表', type: 'switch', source: 'user' },
          {
            key: 'tracker-sync-interval-hours',
            readKey: 'tracker-sync-interval-hours',
            label: 'Tracker 同步间隔',
            desc: '自动同步的时间间隔',
            type: 'select',
            source: 'user',
            options: [
              { label: '每 1 小时', value: '1' },
              { label: '每 6 小时', value: '6' },
              { label: '每 12 小时', value: '12' },
              { label: '每 24 小时', value: '24' },
            ],
          },
          { key: 'enable-upnp', readKey: 'enable-upnp', label: '启用 UPnP', desc: '自动向路由器申请端口映射', type: 'switch', source: 'user' },
          { key: 'task-notification', readKey: 'task-notification', label: '任务通知', desc: '任务完成或失败时记录通知', type: 'switch', source: 'user' },
          { key: 'auto-detect-proxy', readKey: 'auto-detect-proxy', label: '自动检测系统代理', desc: '跟随系统代理设置更新下载引擎代理', type: 'switch', source: 'user' },
          { key: 'keep-seeding', readKey: 'keep-seeding', label: '保持做种', desc: '下载完成后继续上传，重启引擎后生效', type: 'switch', source: 'user' },
        ],
      },
    ],
  },
  {
    id: 'appearance',
    title: '外观',
    desc: '主题与界面配色',
    icon: Palette,
    groups: [
      {
        title: '主题',
        fields: [
          {
            key: 'theme',
            readKey: 'theme',
            label: '主题模式',
            desc: '下载中心跟随平台主题切换',
            type: 'select',
            source: 'user',
            options: [
              { label: '跟随系统', value: 'auto' },
              { label: '浅色', value: 'light' },
              { label: '深色', value: 'dark' },
            ],
          },
          {
            key: 'notification-badge-style',
            readKey: 'notification-badge-style',
            label: '通知徽标',
            desc: '侧栏未读通知的显示方式',
            type: 'select',
            source: 'user',
            options: [
              { label: '显示数量', value: 'count' },
              { label: '显示圆点', value: 'dot' },
              { label: '隐藏', value: 'hidden' },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'downloads',
    title: '下载',
    desc: '并发、分片、文件分配与速度限制',
    icon: Download,
    groups: [
      {
        title: '基础',
        fields: [
          { key: 'dir', readKey: 'dir', label: '默认下载目录', type: 'folder', source: 'system' },
          { key: 'max-concurrent-downloads', readKey: 'maxConcurrentDownloads', label: '最大并发下载数', type: 'number', source: 'system', min: 1, max: 1000 },
          { key: 'split', readKey: 'split', label: '单文件分片数', type: 'number', source: 'system', min: 1, max: 128 },
          { key: 'max-connection-per-server', readKey: 'maxConnectionPerServer', label: '每服务器最大连接数', type: 'number', source: 'system', min: 1, max: 128 },
          { key: 'min-split-size', readKey: 'minSplitSize', label: '最小分片大小（字节）', type: 'number', source: 'system', min: 0 },
          { key: 'file-allocation', readKey: 'fileAllocation', label: '文件分配方式', type: 'select', source: 'system', options: [
            { label: 'none', value: 'none' },
            { label: 'prealloc', value: 'prealloc' },
            { label: 'trunc', value: 'trunc' },
            { label: 'falloc', value: 'falloc' },
          ] },
          { key: 'disk-cache', readKey: 'diskCache', label: '磁盘缓存（字节）', type: 'number', source: 'system', min: 0 },
        ],
      },
      {
        title: '文件',
        fields: [
          { key: 'continue', readKey: 'continue', label: '断点续传', type: 'switch', source: 'system' },
          { key: 'auto-file-renaming', readKey: 'autoFileRenaming', label: '自动重命名', type: 'switch', source: 'system' },
          { key: 'allow-overwrite', readKey: 'allowOverwrite', label: '允许覆盖', type: 'switch', source: 'system' },
          { key: 'enable-mmap', readKey: 'enableMmap', label: '启用内存映射', type: 'switch', source: 'system' },
          {
            key: 'file-deletion-mode',
            readKey: 'file-deletion-mode',
            label: '删除任务文件',
            desc: '删除文件时优先移入系统回收站，避免误删无法恢复',
            type: 'select',
            source: 'user',
            options: [
              { label: '移入回收站', value: 'trash' },
              { label: '永久删除', value: 'permanent' },
            ],
          },
        ],
      },
      {
        title: '速度限制',
        fields: [
          { key: 'max-overall-download-limit', readKey: 'maxOverallDownloadLimit', label: '全局下载限速（字节/秒）', type: 'number', source: 'system', min: 0 },
          { key: 'max-overall-upload-limit', readKey: 'maxOverallUploadLimit', label: '全局上传限速（字节/秒）', type: 'number', source: 'system', min: 0 },
          { key: 'max-download-limit', readKey: 'maxDownloadLimit', label: '单任务下载限速', type: 'number', source: 'system', min: 0 },
          { key: 'max-upload-limit', readKey: 'maxUploadLimit', label: '单任务上传限速', type: 'number', source: 'system', min: 0 },
        ],
      },
      {
        title: '限速计划',
        fields: [
          { key: 'speed-schedule-enable', readKey: 'speed-schedule-enable', label: '启用限速计划', desc: '在指定时间段内自动应用全局限速', type: 'switch', source: 'user' },
          { key: 'speed-schedule-start', readKey: 'speed-schedule-start', label: '开始时间', desc: '格式 HH:mm，支持跨午夜时段', type: 'text', source: 'user' },
          { key: 'speed-schedule-end', readKey: 'speed-schedule-end', label: '结束时间', desc: '格式 HH:mm，到达结束时间后恢复原限速', type: 'text', source: 'user' },
          { key: 'speed-schedule-download-limit', readKey: 'speed-schedule-download-limit', label: '计划下载限速（字节/秒）', desc: '0 表示不限速', type: 'number', source: 'user', min: 0 },
          { key: 'speed-schedule-upload-limit', readKey: 'speed-schedule-upload-limit', label: '计划上传限速（字节/秒）', desc: '0 表示不限速', type: 'number', source: 'user', min: 0 },
        ],
      },
    ],
  },
  {
    id: 'bittorrent',
    title: 'BitTorrent',
    desc: '监听端口、DHT、做种与元数据',
    icon: Share2,
    groups: [
      {
        title: '网络',
        fields: [
          { key: 'listen-port', readKey: 'listenPort', label: 'BT 监听端口', type: 'number', source: 'system', min: 1024, max: 65535 },
          { key: 'dht-listen-port', readKey: 'dhtListenPort', label: 'DHT 监听端口', type: 'number', source: 'system', min: 1024, max: 65535 },
          { key: 'enable-dht', readKey: 'enableDht', label: '启用 IPv4 DHT', type: 'switch', source: 'system' },
          { key: 'enable-dht6', readKey: 'enableDht6', label: '启用 IPv6 DHT', type: 'switch', source: 'system' },
          { key: 'bt-enable-lpd', readKey: 'btEnableLpd', label: '启用本地节点发现', type: 'switch', source: 'system' },
          { key: 'enable-peer-exchange', readKey: 'enablePeerExchange', label: '启用 Peer Exchange', desc: '与已连接节点交换 Peer 信息', type: 'switch', source: 'system' },
          { key: 'bt-external-ip', readKey: 'btExternalIp', label: 'BT 外网 IP', desc: '留空自动检测；路由器端口映射异常时可手动指定', type: 'text', source: 'system' },
          { key: 'peer-geo-enable', readKey: 'peer-geo-enable', label: '节点地理位置', desc: '开启后会向公共 GeoIP 服务查询节点国家，默认关闭', type: 'switch', source: 'user' },
          { key: 'bt-max-peers', readKey: 'btMaxPeers', label: 'BT 最大节点数', type: 'number', source: 'system', min: 0 },
          { key: 'bt-request-peer-speed-limit', readKey: 'btRequestPeerSpeedLimit', label: 'Peer 请求限速（字节/秒）', desc: '0 表示不限制', type: 'number', source: 'system', min: 0 },
          { key: 'bt-force-encryption', readKey: 'btForceEncryption', label: '强制 BT 加密', type: 'switch', source: 'system' },
        ],
      },
      {
        title: '做种',
        fields: [
          { key: 'seed-ratio', readKey: 'seedRatio', label: '分享率上限', type: 'number', source: 'system', min: 0 },
          { key: 'seed-time', readKey: 'seedTime', label: '做种时长（分钟）', type: 'number', source: 'system', min: 0 },
        ],
      },
      {
        title: '元数据',
        fields: [
          { key: 'bt-save-metadata', readKey: 'btSaveMetadata', label: '保存种子元数据', type: 'switch', source: 'system' },
          { key: 'bt-load-saved-metadata', readKey: 'btLoadSavedMetadata', label: '加载已保存元数据', type: 'switch', source: 'system' },
          { key: 'follow-torrent', readKey: 'followTorrent', label: '自动跟随种子', type: 'switch', source: 'system' },
          { key: 'follow-metalink', readKey: 'followMetalink', label: '自动跟随 Metalink', type: 'switch', source: 'system' },
        ],
      },
    ],
  },
  {
    id: 'network',
    title: '网络',
    desc: '代理与 HTTP 连接选项',
    icon: Network,
    groups: [
      {
        title: '代理',
        fields: [
          { key: 'all-proxy', readKey: 'allProxy', label: '全局代理地址', desc: '支持 http:// 与 socks5://，SOCKS5 会自动转换为本地 HTTP 桥接', type: 'text', source: 'system' },
          { key: 'all-proxy-user', readKey: 'allProxyUser', label: '全局代理用户名', type: 'text', source: 'system' },
          { key: 'all-proxy-passwd', readKey: 'allProxyPasswd', label: '全局代理密码', desc: '出于安全考虑不回显，留空表示不修改', type: 'text', source: 'system' },
          { key: 'http-proxy', readKey: 'httpProxy', label: 'HTTP 代理', type: 'text', source: 'system' },
          { key: 'http-proxy-user', readKey: 'httpProxyUser', label: 'HTTP 代理用户名', type: 'text', source: 'system' },
          { key: 'http-proxy-passwd', readKey: 'httpProxyPasswd', label: 'HTTP 代理密码', desc: '出于安全考虑不回显，留空表示不修改', type: 'text', source: 'system' },
          { key: 'https-proxy', readKey: 'httpsProxy', label: 'HTTPS 代理', type: 'text', source: 'system' },
          { key: 'https-proxy-user', readKey: 'httpsProxyUser', label: 'HTTPS 代理用户名', type: 'text', source: 'system' },
          { key: 'https-proxy-passwd', readKey: 'httpsProxyPasswd', label: 'HTTPS 代理密码', desc: '出于安全考虑不回显，留空表示不修改', type: 'text', source: 'system' },
          { key: 'ftp-proxy', readKey: 'ftpProxy', label: 'FTP 代理', type: 'text', source: 'system' },
          { key: 'ftp-proxy-user', readKey: 'ftpProxyUser', label: 'FTP 代理用户名', type: 'text', source: 'system' },
          { key: 'ftp-proxy-passwd', readKey: 'ftpProxyPasswd', label: 'FTP 代理密码', desc: '出于安全考虑不回显，留空表示不修改', type: 'text', source: 'system' },
          { key: 'no-proxy', readKey: 'noProxy', label: '不使用代理的地址', type: 'text', source: 'system' },
          { key: 'proxy-method', readKey: 'proxyMethod', label: '代理方式', type: 'select', source: 'system', options: [
            { label: 'get', value: 'get' },
            { label: 'tunnel', value: 'tunnel' },
          ] },
          { key: 'stream-piece-selector', readKey: 'streamPieceSelector', label: '流片段选择器', type: 'select', source: 'system', options: [
            { label: '默认', value: 'default' },
            { label: '顺序', value: 'inorder' },
            { label: '随机', value: 'random' },
            { label: '几何', value: 'geom' },
          ] },
          { key: 'uri-selector', readKey: 'uriSelector', label: 'URI 选择器', type: 'select', source: 'system', options: [
            { label: '反馈', value: 'feedback' },
            { label: '顺序', value: 'inorder' },
            { label: '自适应', value: 'adaptive' },
          ] },
        ],
      },
      {
        title: 'HTTP',
        fields: [
          { key: 'enable-http-keep-alive', readKey: 'enableHttpKeepAlive', label: '保持连接', type: 'switch', source: 'system' },
          { key: 'enable-http-pipelining', readKey: 'enableHttpPipelining', label: 'HTTP 管道', type: 'switch', source: 'system' },
          { key: 'http-accept-gzip', readKey: 'httpAcceptGzip', label: '接受 GZip', type: 'switch', source: 'system' },
          { key: 'http-no-cache', readKey: 'httpNoCache', label: '禁用缓存', type: 'switch', source: 'system' },
        ],
      },
    ],
  },
  {
    id: 'advanced',
    title: '高级',
    desc: '重试、证书、超时与请求头',
    icon: Wrench,
    groups: [
      {
        title: '引擎 RPC',
        fields: [
          { key: 'rpc-listen-port', readKey: 'rpcListenPort', label: 'RPC 监听端口', desc: '修改后保存并自动重启引擎，避免运行时切换失败', type: 'number', source: 'system', min: 1024, max: 65535 },
        ],
      },
      {
        title: '可靠性与安全',
        fields: [
          { key: 'connect-timeout', readKey: 'connectTimeout', label: '连接超时（秒）', type: 'number', source: 'system', min: 1 },
          { key: 'timeout', readKey: 'timeout', label: '传输超时（秒）', type: 'number', source: 'system', min: 1 },
          { key: 'max-tries', readKey: 'maxTries', label: '最大重试次数', type: 'number', source: 'system', min: 0 },
          { key: 'retry-wait', readKey: 'retryWait', label: '重试等待（秒）', type: 'number', source: 'system', min: 0 },
          { key: 'lowest-speed-limit', readKey: 'lowestSpeedLimit', label: '最低速度限制', type: 'text', source: 'system' },
          { key: 'max-file-not-found', readKey: 'maxFileNotFound', label: '最大 404 次数', type: 'number', source: 'system', min: 0 },
          { key: 'max-resume-failure-tries', readKey: 'maxResumeFailureTries', label: '断点续传失败上限', type: 'number', source: 'system', min: 0, max: 100 },
        ],
      },
      {
        title: '请求',
        fields: [
          { key: 'user-agent', readKey: 'userAgent', label: 'User-Agent', type: 'text', source: 'system' },
          { key: 'referer', readKey: 'referer', label: 'Referer', type: 'text', source: 'system' },
          { key: 'remote-time', readKey: 'remoteTime', label: '使用服务器时间', type: 'switch', source: 'system' },
          { key: 'check-integrity', readKey: 'checkIntegrity', label: '校验文件完整性', type: 'switch', source: 'system' },
          { key: 'reuse-uri', readKey: 'reuseUri', label: '重用链接', type: 'switch', source: 'system' },
          { key: 'conditional-get', readKey: 'conditionalGet', label: '条件获取', desc: '仅在远端文件更新时重新下载', type: 'switch', source: 'system' },
          { key: 'checksum', readKey: 'checksum', label: '校验和', desc: '格式：algo=digest', type: 'text', source: 'system' },
          { key: 'realtime-chunk-checksum', readKey: 'realtimeChunkChecksum', label: '实时块校验', type: 'switch', source: 'system' },
        ],
      },
    ],
  },
  {
    id: 'about',
    title: '关于',
    desc: '版本与组件信息',
    icon: Info,
    groups: [],
  },
];
