import { localized } from '../../i18n';
import { DOWNLOAD_LOCALES } from '../../../../../../shared/download/locales';
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  Clapperboard,
  Download,
  FolderOpen,
  Gauge,
  Globe2,
  Info,
  Keyboard,
  Network,
  Palette,
  Router,
  Settings2,
  Share2,
  ShieldCheck,
  Wrench,
} from 'lucide-react';

/** 字段类型 */
export type SettingFieldType =
  | 'text'
  | 'password'
  | 'number'
  | 'switch'
  | 'select'
  | 'folder'
  | 'time';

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
  /** 禁用原因，存在时字段不可编辑 */
  disabledReason?: string;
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
  'keep-seeding',
];

/** 设置卡片定义 */
export const SETTING_CARDS: SettingCardDef[] = localized([
  {
    id: 'general',
    title: "General",
    desc: "Download behavior, notifications and task options",
    icon: Settings2,
    groups: [
      {
        title: "Behavior",
        fields: [
          { key: 'auto-sync-tracker', readKey: 'auto-sync-tracker', label: "Auto-sync trackers", desc: "Automatically update the public BT tracker list", type: 'switch', source: 'user' },
          {
            key: 'tracker-sync-interval-hours',
            readKey: 'tracker-sync-interval-hours',
            label: "Tracker sync interval",
            desc: "Auto-sync interval",
            type: 'select',
            source: 'user',
            options: [
              { label: "Every 1 hour", value: '1' },
              { label: "Every 6 hours", value: '6' },
              { label: "Every 12 hours", value: '12' },
              { label: "Every 24 hours", value: '24' },
            ],
          },
          { key: 'tracker-max-count', readKey: 'tracker-max-count', label: "Max trackers", desc: "Max trackers selected and written to the engine", type: 'number', source: 'user', min: 5, max: 200 },
          { key: 'tracker-min-success-rate', readKey: 'tracker-min-success-rate', label: "Min tracker success rate", desc: "Trackers that keep failing below this success rate enter cooldown (0~1)", type: 'number', source: 'user', min: 0, max: 1 },
          { key: 'tracker-probe-enabled', readKey: 'tracker-probe-enabled', label: "Tracker health probe", desc: "Probe tracker reachability and latency after syncing", type: 'switch', source: 'user' },
          { key: 'task-notification', readKey: 'task-notification', label: "Task notification master switch", desc: "Disables both in-app and system task notifications", type: 'switch', source: 'user' },
          { key: 'notify-in-app-on-complete', readKey: 'notify-in-app-on-complete', label: "In-app completion notification", desc: "Record task completions in the notification center", type: 'switch', source: 'user' },
          { key: 'notify-in-app-on-error', readKey: 'notify-in-app-on-error', label: "In-app failure notification", desc: "Record task failures in the notification center", type: 'switch', source: 'user' },
          { key: 'notify-on-add', readKey: 'notify-on-add', label: "System received notification", desc: "Show a system notification when a download task is received", type: 'switch', source: 'user' },
          { key: 'notify-on-start', readKey: 'notify-on-start', label: "System start notification", desc: "Show a system notification when a download task starts", type: 'switch', source: 'user' },
          { key: 'notify-on-complete', readKey: 'notify-on-complete', label: "System completion notification", desc: "Show a system notification when a task completes", type: 'switch', source: 'user' },
          { key: 'notify-on-error', readKey: 'notify-on-error', label: "System failure notification", desc: "Show a system notification when a task fails or the engine errors", type: 'switch', source: 'user' },
          { key: 'notification-quiet-hours-enabled', readKey: 'notification-quiet-hours-enabled', label: "Enable quiet hours", desc: "Skip system popups during the range below; in-app notifications are still recorded", type: 'switch', source: 'user' },
          { key: 'notification-quiet-hours-start', readKey: 'notification-quiet-hours-start', label: "Quiet hours start", desc: "24-hour time, for example 23:00", type: 'time', source: 'user' },
          { key: 'notification-quiet-hours-end', readKey: 'notification-quiet-hours-end', label: "Quiet hours end", desc: "Ranges where the end is earlier than the start cross midnight", type: 'time', source: 'user' },
          { key: 'auto-detect-proxy', readKey: 'auto-detect-proxy', label: "Auto-detect system proxy", desc: "Update the download engine proxy from system proxy settings", type: 'switch', source: 'user' },
          { key: 'keep-seeding', readKey: 'keep-seeding', label: "Keep seeding", desc: "Keep uploading after the download completes; takes effect after the engine restarts", type: 'switch', source: 'user' },
          { key: 'resume-all-when-app-launched', readKey: 'resume-all-when-app-launched', label: "Resume tasks on startup", desc: "Automatically resume unfinished tasks when the app starts", type: 'switch', source: 'user' },
        ],
      },
    ],
  },
  {
    id: 'appearance',
    title: "Appearance",
    desc: "Theme and interface colors",
    icon: Palette,
    groups: [
      {
        title: "Theme",
        fields: [
          {
            key: 'theme',
            readKey: 'theme',
            label: "Theme mode",
            desc: "The download center follows the platform theme",
            type: 'select',
            source: 'user',
            options: [
              { label: "Follow system", value: 'auto' },
              { label: "Light", value: 'light' },
              { label: "Dark", value: 'dark' },
            ],
          },
          {
            key: 'notification-badge-style',
            readKey: 'notification-badge-style',
            label: "Notification badge",
            desc: "How unread notifications appear in the sidebar",
            type: 'select',
            source: 'user',
            options: [
              { label: "Show count", value: 'count' },
              { label: "Show dot", value: 'dot' },
              { label: "Hide", value: 'hidden' },
            ],
          },
        ],
      },
      {
        title: "Language and display",
        fields: [
          {
            key: 'locale',
            readKey: 'locale',
            label: "Language",
            desc: "Switch the display language immediately",
            type: 'select',
            source: 'user',
            options: DOWNLOAD_LOCALES.map((locale) => ({
              label: locale.nativeLabel,
              value: locale.value,
            })),
          },
          {
            key: 'accent-color',
            readKey: 'accent-color',
            label: "Accent color",
            desc: "Highlight color used by buttons and the active sidebar item",
            type: 'select',
            source: 'user',
            options: [
              { label: "Blue", value: 'blue' },
              { label: "Teal", value: 'teal' },
              { label: "Violet", value: 'violet' },
              { label: "Amber", value: 'amber' },
              { label: "Rose", value: 'rose' },
            ],
          },
          {
            key: 'byte-units',
            readKey: 'byte-units',
            label: "Byte units",
            desc: "Binary uses 1024 bytes per unit, decimal uses 1000",
            type: 'select',
            source: 'user',
            options: [
              { label: "Binary (1 KB = 1024 B)", value: 'binary' },
              { label: "Decimal (1 KB = 1000 B)", value: 'decimal' },
            ],
          },
          {
            key: 'reduce-motion',
            readKey: 'reduce-motion',
            label: "Reduce motion",
            desc: "Disable non-essential animations and transitions",
            type: 'switch',
            source: 'user',
          },
          {
            key: 'speed-effect',
            readKey: 'speed-effect',
            label: "Speed effect",
            desc: "Show a subtle animated highlight on active transfer speeds",
            type: 'switch',
            source: 'user',
          },
          {
            key: 'date-display',
            readKey: 'date-display',
            label: "Date display",
            desc: "Choose whether task dates use absolute time or relative time",
            type: 'select',
            source: 'user',
            options: [
              { label: "Absolute date and time", value: 'absolute' },
              { label: "Relative time", value: 'relative' },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'downloads',
    title: "Download",
    desc: "Concurrency, pieces, file allocation and speed limits",
    icon: Download,
    groups: [
      {
        title: "Basics",
        fields: [
          { key: 'dir', readKey: 'dir', label: "Default download directory", type: 'folder', source: 'system' },
          { key: 'max-concurrent-downloads', readKey: 'maxConcurrentDownloads', label: "Max concurrent downloads", type: 'number', source: 'system', min: 1, max: 1000 },
          { key: 'max-download-result', readKey: 'maxDownloadResult', label: "Max retained results", desc: "Max completed tasks kept in memory; 0 means unlimited", type: 'number', source: 'system', min: 0 },
          { key: 'split', readKey: 'split', label: "Pieces per file", type: 'number', source: 'system', min: 1, max: 128 },
          { key: 'max-connection-per-server', readKey: 'maxConnectionPerServer', label: "Max connections per server", type: 'number', source: 'system', min: 1, max: 128 },
          { key: 'min-split-size', readKey: 'minSplitSize', label: "Min piece size (bytes)", type: 'number', source: 'system', min: 0 },
          { key: 'file-allocation', readKey: 'fileAllocation', label: "File allocation", type: 'select', source: 'system', options: [
            { label: 'none', value: 'none' },
            { label: 'prealloc', value: 'prealloc' },
            { label: 'trunc', value: 'trunc' },
            { label: 'falloc', value: 'falloc' },
          ] },
          { key: 'disk-cache', readKey: 'diskCache', label: "Disk cache (bytes)", type: 'number', source: 'system', min: 0 },
        ],
      },
      {
        title: "Files",
        fields: [
          { key: 'continue', readKey: 'continue', label: "Resume support", type: 'switch', source: 'system' },
          { key: 'auto-file-renaming', readKey: 'autoFileRenaming', label: "Auto rename", type: 'switch', source: 'system' },
          { key: 'allow-overwrite', readKey: 'allowOverwrite', label: "Allow overwrite", type: 'switch', source: 'system' },
          { key: 'enable-mmap', readKey: 'enableMmap', label: "Enable memory mapping", type: 'switch', source: 'system' },
          { key: 'max-mmap-limit', readKey: 'maxMmapLimit', label: "Memory-map limit (bytes)", desc: "Maximum mapping size allowed when memory mapping is enabled", type: 'number', source: 'system', min: 0 },
          { key: 'no-file-allocation-limit', readKey: 'noFileAllocationLimit', label: "No-allocation file size limit (bytes)", desc: "Files smaller than this skip preallocation", type: 'number', source: 'system', min: 0 },
          { key: 'keep-unfinished-download-result', readKey: 'keepUnfinishedDownloadResult', label: "Keep unfinished task results", desc: "Keep unfinished download results for later resumption", type: 'switch', source: 'system' },
          {
            key: 'file-deletion-mode',
            readKey: 'file-deletion-mode',
            label: "Delete task files",
            desc: "Move deleted files to the system trash first to avoid irreversible mistakes",
            type: 'select',
            source: 'user',
            options: [
              { label: "Move to trash", value: 'trash' },
              { label: "Delete permanently", value: 'permanent' },
            ],
          },
        ],
      },
      {
        title: "Per-task speed limit",
        fields: [
          { key: 'max-download-limit', readKey: 'maxDownloadLimit', label: "Per-task download limit", type: 'number', source: 'system', min: 0 },
          { key: 'max-upload-limit', readKey: 'maxUploadLimit', label: "Per-task upload limit", type: 'number', source: 'system', min: 0 },
        ],
      },
    ],
  },
  {
    id: 'directories',
    title: "Download directories",
    desc: "Manage favorite and recent download directories",
    icon: FolderOpen,
    groups: [],
  },
  {
    id: 'shortcuts',
    title: "Keyboard shortcuts",
    desc: "View, rebind and restore download center commands",
    icon: Keyboard,
    groups: [],
  },
  {
    id: 'bittorrent',
    title: 'BitTorrent',
    desc: "Listen ports, DHT, seeding and metadata",
    icon: Share2,
    groups: [
      {
        title: "Network",
        fields: [
          { key: 'listen-port', readKey: 'listenPort', label: "BT listen port", type: 'number', source: 'system', min: 1024, max: 65535 },
          { key: 'dht-listen-port', readKey: 'dhtListenPort', label: "DHT listen port", type: 'number', source: 'system', min: 1024, max: 65535 },
          { key: 'enable-dht', readKey: 'enableDht', label: "Enable IPv4 DHT", type: 'switch', source: 'system' },
          { key: 'enable-dht6', readKey: 'enableDht6', label: "Enable IPv6 DHT", type: 'switch', source: 'system' },
          { key: 'bt-enable-lpd', readKey: 'btEnableLpd', label: "Enable local peer discovery", type: 'switch', source: 'system' },
          { key: 'enable-peer-exchange', readKey: 'enablePeerExchange', label: "Enable Peer Exchange", desc: "Exchange peer information with connected peers", type: 'switch', source: 'system' },
          { key: 'bt-external-ip', readKey: 'btExternalIp', label: "BT external IP", desc: "Leave empty for auto-detection; enter manually if router port mapping fails", type: 'text', source: 'system' },
          { key: 'bt-max-peers', readKey: 'btMaxPeers', label: "BT max peers", type: 'number', source: 'system', min: 0 },
          { key: 'bt-request-peer-speed-limit', readKey: 'btRequestPeerSpeedLimit', label: "Peer request rate limit (bytes/s)", desc: "0 means unlimited", type: 'number', source: 'system', min: 0 },
          { key: 'bt-force-encryption', readKey: 'btForceEncryption', label: "Force BT encryption", type: 'switch', source: 'system' },
          { key: 'bt-require-crypto', readKey: 'btRequireCrypto', label: "Require BT encryption", desc: "Reject unencrypted connections and prefer encrypted handshakes", type: 'switch', source: 'system' },
          { key: 'bt-min-crypto-level', readKey: 'btMinCryptoLevel', label: "Minimum encryption level", type: 'select', source: 'system', options: [
            { label: 'plain', value: 'plain' },
            { label: 'arc', value: 'arc' },
          ] },
          { key: 'bt-prioritize-piece', readKey: 'btPrioritizePiece', label: "Piece priority strategy", desc: "Prefer pieces at the start or end of files", type: 'select', source: 'system', options: [
            { label: 'head', value: 'head' },
            { label: 'tail', value: 'tail' },
            { label: 'head,tail', value: 'head,tail' },
          ] },
          { key: 'bt-remove-unselected-file', readKey: 'btRemoveUnselectedFile', label: "Remove unselected files", desc: "Delete unselected files after the download completes", type: 'switch', source: 'system' },
          { key: 'bt-stop-timeout', readKey: 'btStopTimeout', label: "BT stall timeout (seconds)", desc: "0 disables auto-stop on low speed", type: 'number', source: 'system', min: 0 },
          { key: 'bt-tracker-interval', readKey: 'btTrackerInterval', label: "Tracker request interval (seconds)", desc: "0 uses the interval returned by the tracker", type: 'number', source: 'system', min: 0 },
          { key: 'dht-entry-point', readKey: 'dhtEntryPoint', label: "DHT bootstrap nodes", desc: "Format HOST:PORT", type: 'text', source: 'system' },
          { key: 'peer-agent', readKey: 'peerAgent', label: 'Peer Agent', desc: "Client identifier reported to trackers", type: 'text', source: 'system' },
          { key: 'peer-id-prefix', readKey: 'peerIdPrefix', label: "Peer ID prefix", desc: "Custom peer ID prefix", type: 'text', source: 'system' },
        ],
      },
      {
        title: "Seeding",
        fields: [
          { key: 'seed-ratio', readKey: 'seedRatio', label: "Max share ratio", type: 'number', source: 'system', min: 0 },
          { key: 'seed-time', readKey: 'seedTime', label: "Seed time (minutes)", type: 'number', source: 'system', min: 0 },
          { key: 'bt-seed-unverified', readKey: 'btSeedUnverified', label: "Seed files before verification", desc: "Seed before hash verification to speed up sharing", type: 'switch', source: 'system' },
        ],
      },
      {
        title: "Metadata",
        fields: [
          { key: 'bt-save-metadata', readKey: 'btSaveMetadata', label: "Save torrent metadata", type: 'switch', source: 'system' },
          { key: 'bt-load-saved-metadata', readKey: 'btLoadSavedMetadata', label: "Load saved metadata", type: 'switch', source: 'system' },
          { key: 'bt-metadata-only', readKey: 'btMetadataOnly', label: "Download metadata only", desc: "Fetch only torrent metadata without downloading file contents", type: 'switch', source: 'system' },
          { key: 'rpc-save-upload-metadata', readKey: 'rpcSaveUploadMetadata', label: "Save uploaded metadata", desc: "Automatically save metadata for torrents uploaded via RPC", type: 'switch', source: 'system' },
          { key: 'follow-torrent', readKey: 'followTorrent', label: "Follow torrents automatically", type: 'switch', source: 'system' },
          { key: 'follow-metalink', readKey: 'followMetalink', label: "Follow Metalink automatically", type: 'switch', source: 'system' },
        ],
      },
    ],
  },
  {
    id: 'network',
    title: "Network",
    desc: "Proxy and HTTP connection options",
    icon: Network,
    groups: [
      {
        title: 'HTTP',
        fields: [
          { key: 'proxy-method', readKey: 'proxyMethod', label: "Proxy mode", type: 'select', source: 'system', options: [
            { label: 'get', value: 'get' },
            { label: 'tunnel', value: 'tunnel' },
          ] },
          { key: 'stream-piece-selector', readKey: 'streamPieceSelector', label: "Stream piece selector", type: 'select', source: 'system', options: [
            { label: "Default", value: 'default' },
            { label: "Sequential", value: 'inorder' },
            { label: "Random", value: 'random' },
            { label: "Geometric", value: 'geom' },
          ] },
          { key: 'uri-selector', readKey: 'uriSelector', label: "URI selector", type: 'select', source: 'system', options: [
            { label: "Feedback", value: 'feedback' },
            { label: "Sequential", value: 'inorder' },
            { label: "Adaptive", value: 'adaptive' },
          ] },
          { key: 'enable-http-keep-alive', readKey: 'enableHttpKeepAlive', label: "Keep-alive", type: 'switch', source: 'system' },
          { key: 'enable-http-pipelining', readKey: 'enableHttpPipelining', label: "HTTP pipelining", type: 'switch', source: 'system' },
          { key: 'http-accept-gzip', readKey: 'httpAcceptGzip', label: "Accept GZip", type: 'switch', source: 'system' },
          { key: 'http-no-cache', readKey: 'httpNoCache', label: "Disable cache", type: 'switch', source: 'system' },
          { key: 'http-user', readKey: 'httpUser', label: "HTTP username", type: 'text', source: 'system' },
          { key: 'http-passwd', readKey: 'httpPasswd', label: "HTTP password", type: 'password', source: 'system' },
          { key: 'disable-ipv6', readKey: 'disableIpv6', label: "Disable IPv6", desc: "Use IPv4 only for connections", type: 'switch', source: 'system' },
        ],
      },
      {
        title: 'FTP / SSH',
        fields: [
          { key: 'ftp-user', readKey: 'ftpUser', label: "FTP username", type: 'text', source: 'system' },
          { key: 'ftp-passwd', readKey: 'ftpPasswd', label: "FTP password", type: 'password', source: 'system' },
          { key: 'ssh-host-key-md', readKey: 'sshHostKeyMd', label: "SSH host key fingerprint", desc: "Format md5 or sha-1", type: 'text', source: 'system' },
        ],
      },
    ],
  },
  {
    id: 'speedLimit',
    title: "Speed limit",
    desc: "Dual speed limits, low-speed mode, schedule and adaptive mode",
    icon: Gauge,
    groups: [],
  },
  {
    id: 'proxy',
    title: "Proxy",
    desc: "Scopes, bypass list, system proxy and SOCKS5 bridge",
    icon: ShieldCheck,
    groups: [],
  },
  {
    id: 'nat',
    title: "NAT and port mapping",
    desc: "Protocol capabilities, mapping TTL, gateway and STUN servers",
    icon: Router,
    groups: [],
  },
  {
    id: 'natDiagnostics',
    title: "Network diagnostics",
    desc: "NAT type, port reachability and diagnostics export",
    icon: Activity,
    groups: [],
  },
  {
    id: 'geoip',
    title: "GeoIP database",
    desc: "Local database download, version, updates and privacy controls",
    icon: Globe2,
    groups: [],
  },
  {
    id: 'mediaTools',
    title: "Media tools",
    desc: "FFmpeg and FFprobe status for HLS/DASH merging",
    icon: Clapperboard,
    groups: [],
  },
  {
    id: 'advanced',
    title: "Advanced",
    desc: "Retries, certificates, timeouts and request headers",
    icon: Wrench,
    groups: [
      {
        title: "Engine RPC",
        fields: [
          { key: 'rpc-listen-port', readKey: 'rpcListenPort', label: "RPC listen port", desc: "Save and restart the engine automatically to avoid runtime switch failures", type: 'number', source: 'system', min: 1024, max: 65535 },
        ],
      },
      {
        title: "Reliability and security",
        fields: [
          { key: 'connect-timeout', readKey: 'connectTimeout', label: "Connection timeout (seconds)", type: 'number', source: 'system', min: 1 },
          { key: 'timeout', readKey: 'timeout', label: "Transfer timeout (seconds)", type: 'number', source: 'system', min: 1 },
          { key: 'max-tries', readKey: 'maxTries', label: "Max retries", type: 'number', source: 'system', min: 0 },
          { key: 'retry-wait', readKey: 'retryWait', label: "Retry wait (seconds)", type: 'number', source: 'system', min: 0 },
          { key: 'lowest-speed-limit', readKey: 'lowestSpeedLimit', label: "Minimum speed limit", type: 'text', source: 'system' },
          { key: 'max-file-not-found', readKey: 'maxFileNotFound', label: "Max 404 count", type: 'number', source: 'system', min: 0 },
          { key: 'max-resume-failure-tries', readKey: 'maxResumeFailureTries', label: "Resume failure limit", type: 'number', source: 'system', min: 0, max: 100 },
        ],
      },
      {
        title: "Request",
        fields: [
          { key: 'user-agent', readKey: 'userAgent', label: 'User-Agent', type: 'text', source: 'system' },
          { key: 'referer', readKey: 'referer', label: 'Referer', type: 'text', source: 'system' },
          { key: 'remote-time', readKey: 'remoteTime', label: "Use server time", type: 'switch', source: 'system' },
          { key: 'check-integrity', readKey: 'checkIntegrity', label: "Verify file integrity", type: 'switch', source: 'system' },
          { key: 'reuse-uri', readKey: 'reuseUri', label: "Reuse link", type: 'switch', source: 'system' },
          { key: 'conditional-get', readKey: 'conditionalGet', label: "Conditional fetch", desc: "Re-download only when the remote file changes", type: 'switch', source: 'system' },
          { key: 'checksum', readKey: 'checksum', label: "Checksum", desc: "Format: algo=digest", type: 'text', source: 'system' },
          { key: 'realtime-chunk-checksum', readKey: 'realtimeChunkChecksum', label: "Real-time chunk verification", type: 'switch', source: 'system' },
        ],
      },
    ],
  },
  {
    id: 'about',
    title: "About",
    desc: "Version and component information",
    icon: Info,
    groups: [],
  },
]);
