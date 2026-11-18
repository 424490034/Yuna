# Download Files i18n Key Usage Report

> 本报告由 `pnpm run i18n:usage` 生成，内容稳定可复现，请勿手工编辑。
> 生成脚本：`scripts/i18n-usage.ts`。
> 字典：`src/renderer/src/features/downloadFiles/i18n/messages.zh-CN.ts`。
> 扫描范围：`src/renderer/**/*.ts`、`src/renderer/**/*.tsx`。
> 本文档只提供使用率证据，不修改字典，也不直接删除 key。

## 1. 命令与口径

```bash
pnpm run i18n:usage
```

- 静态使用：`t("...")`、`t('...')`、`localized({ "...": ... })`、`localized([...])` 中可静态确定的字符串 key。
- 动态使用：模板字符串、变量、对象索引、属性访问等；可解析本地/导入常量表的标为强候选，属性访问启发式标为弱候选，其余列为待人工确认。
- 测试代码计入静态引用，但在统计表中单独列出；测试引用 key 同样不能直接删除。
- 普通字符串、样式文本和注释不计入静态使用，仅作为“源码同文字面量证据”。

## 2. 覆盖率统计

| 指标 | 数量 | 占字典比例 |
| --- | --- | --- |
| 字典 key 总数 | 1745 | 100.0% |
| 静态引用 key（生产代码） | 1584 | 90.8% |
| 静态引用 key（测试代码） | 93 | 5.3% |
| 静态引用 key（合计去重） | 1584 | 90.8% |
| 动态强候选 key | 12 | 0.7% |
| 动态弱候选 key | 170 | 9.7% |
| 源码同文字面量证据 key | 1601 | 91.7% |
| 未使用 key（静态视角） | 161 | 9.2% |
| 未使用且无任何证据 key | 144 | 8.3% |
| 覆盖率（静态） | - | 90.8% |
| 覆盖率（静态+动态强候选） | - | 91.0% |
| 覆盖率（静态+动态弱候选） | - | 91.3% |
| 覆盖率（含源码字面量证据） | - | 91.7% |

- 扫描文件：生产 3458 个，测试 687 个。
- t/localized 调用点：1997 个。
- 字典重复 key：0 个。

## 3. 动态 / 待人工确认用法

| 位置 | API | 表达式 | 分类 | 证据 | 候选 key |
| --- | --- | --- | --- | --- | --- |
| src/renderer/src/features/downloadFiles/components/AddTaskDialog/TaskConflictDialog.tsx:109 | t | `REASON_MESSAGES[conflict.reason]` | 对象索引（可解析常量表） | strong | `A task for the same link is already in the download queue.`、`A task for the same torrent is already in the download queue.`、`The same torrent exists in the target directory with a different file selection.` |
| src/renderer/src/features/downloadFiles/onboarding/components/LanguageStep.tsx:84 | t | `option.labelKey` | 属性访问（弱候选） | weak | `English`、`Simplified Chinese` |
| src/renderer/src/features/downloadFiles/pages/CreateTorrent/utils.ts:12 | localized | `...[16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384].map((kib) => ({ value: String(kib * 1024), label: \`${kib} KiB\`, }))` | localized 展开表达式（未识别） | manual | - |
| src/renderer/src/features/downloadFiles/pages/Dashboard/components/tiles/DashboardTaskRow.tsx:199 | t | `ACTION_LABELS[action]` | 对象索引（可解析常量表） | strong | `Pause`、`Resume`、`Retry` |
| src/renderer/src/features/downloadFiles/pages/Dashboard/components/tiles/DashboardTaskRow.tsx:200 | t | `ACTION_LABELS[action]` | 对象索引（可解析常量表） | strong | `Pause`、`Resume`、`Retry` |
| src/renderer/src/features/downloadFiles/pages/Downloads/components/MediaTaskPanel.tsx:271 | t | `MEDIA_STATUS_LABELS[task.status]` | 对象索引（可解析常量表） | strong | `Cancelled`、`Completed`、`Downloading`、`Failed`、`Paused`、`Queued` |
| src/renderer/src/features/downloadFiles/pages/Downloads/components/RetryParamsForm.tsx:29 | t | `field.label` | 属性访问（弱候选） | weak | `Accent color`、`Accept GZip`、`Adaptive`、`All`、`All types`、`Allow overwrite`、`Amber`、`App update`、`Archive`、`Audio`、`Auto`、`Auto (UPnP + NAT-PMP)` 等 169 个 |
| src/renderer/src/features/downloadFiles/pages/Downloads/hooks/__tests__/useMagnetMetadataSelection.test.tsx:173 | t | `reasonText` | 动态标识符（未识别） | manual | - |
| src/renderer/src/features/downloadFiles/pages/Integration/components/ExtensionCaptureCard.tsx:155 | t | `store.label` | 属性访问（弱候选） | weak | `Accent color`、`Accept GZip`、`Adaptive`、`All`、`All types`、`Allow overwrite`、`Amber`、`App update`、`Archive`、`Audio`、`Auto`、`Auto (UPnP + NAT-PMP)` 等 169 个 |

## 4. 未登记字面量

`t()` 的字面量未登记通常意味着 key 拼写错误或字典缺项；`localized()` 的未登记值可能是枚举/ID/语言码等技术值，需人工判断是否需要登记。

### 4.1 t() 未登记字面量（26）

| 位置 | 字面量 | 测试 |
| --- | --- | --- |
| src/renderer/src/features/downloadFiles/i18n/__tests__/i18n.test.tsx:99 | `Unmapped key` | 是 |
| src/renderer/src/features/downloadFiles/pages/Downloads/hooks/useMediaTasks.ts:164 | `Failed to pause media download` | 否 |
| src/renderer/src/features/downloadFiles/pages/Downloads/hooks/useMediaTasks.ts:194 | `Failed to resume media download` | 否 |
| src/renderer/src/features/downloadFiles/pages/Integration/components/NativeHostCard.tsx:76 | `When available, the extension prefers the native messaging host and falls back to the local bridge. The host only forwards validated download messages to the loopback bridge.` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginConsentDialog.tsx:63 | `Review new plugin permissions` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginConsentDialog.tsx:64 | `Confirm and continue` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginConsentDialog.tsx:82 | `{0} v{1} requests new permissions. Review every addition before continuing.` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginConsentDialog.tsx:91 | `New required permissions` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginConsentDialog.tsx:112 | `New optional permissions default to denied` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginConsentDialog.tsx:128 | `Granted` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginConsentDialog.tsx:128 | `Denied` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginConsentDialog.tsx:134 | `Toggle {0} permission` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginConsentDialog.tsx:145 | `New plugin commands` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginConsentDialog.tsx:155 | `New plugin hooks` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginConsentDialog.tsx:167 | `Script entry changed from {0} to {1}` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginConsentDialog.tsx:168 | `none` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginConsentDialog.tsx:169 | `none` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginPermissions.tsx:69 | `Required permissions are always granted to this plugin.` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginPermissions.tsx:93 | `Optional permissions default to denied. Revoking a permission blocks the matching plugin capability immediately.` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginPermissions.tsx:106 | `Granted` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginPermissions.tsx:106 | `Denied` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginPermissions.tsx:112 | `Toggle {0} permission` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginRemoteMarketplace.tsx:148 | `Install plugins from a remote HTTPS index. The index and every package must carry a valid Ed25519 signature.` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/components/PluginRemoteMarketplace.tsx:210 | `Remote marketplace rejected: {0}` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/hooks/usePluginOperations.ts:122 | `Plugin permissions updated` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/hooks/usePluginOperations.ts:125 | `Failed to update plugin permissions` | 否 |

### 4.2 localized() 未登记 UI 文案（15）

| 位置 | 字面量 | 测试 |
| --- | --- | --- |
| src/renderer/src/features/downloadFiles/components/Sidebar/index.tsx:45 | `Trackers` | 否 |
| src/renderer/src/features/downloadFiles/pages/Dashboard/constants.ts:40 | `NAT` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/constants.ts:52 | `Hash, HMAC, encode and generate random bytes` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/constants.ts:53 | `Probe and process local media with the host FFmpeg binary; outputs stay in plugin temporary storage` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/components/NatSettingsPanel.tsx:34 | `UPnP` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/components/NatSettingsPanel.tsx:35 | `NAT-PMP` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/components/NatSettingsPanel.tsx:36 | `PCP` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:88 | `Download behavior, notifications and task options` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:172 | `简体中文` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:281 | `BitTorrent` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:312 | `Peer Agent` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:344 | `HTTP` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:371 | `FTP / SSH` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:449 | `User-Agent` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:450 | `Referer` | 否 |

### 4.3 localized() 未登记技术值（492 个引用点，263 个唯一值）

以下值通常是枚举、ID、路径或语言码，`localized()` 会原样回退；默认不视为字典缺项，需人工判断。

<details>
<summary>展开查看 263 个技术值</summary>

- `1`（1 次）
- `12`（1 次）
- `24`（1 次）
- `6`（1 次）
- `about`（1 次）
- `accent-color`（2 次）
- `adaptive`（1 次）
- `advanced`（1 次）
- `all`（2 次）
- `allow-overwrite`（1 次）
- `allowOverwrite`（1 次）
- `amber`（1 次）
- `appearance`（1 次）
- `arc`（2 次）
- `archive`（1 次）
- `audio`（2 次）
- `auto`（4 次）
- `auto-detect-proxy`（2 次）
- `auto-file-renaming`（1 次）
- `auto-sync-tracker`（2 次）
- `autoFileRenaming`（1 次）
- `binary`（1 次）
- `bittorrent`（1 次）
- `blacklist`（1 次）
- `blue`（1 次）
- `bt-enable-lpd`（1 次）
- `bt-external-ip`（1 次）
- `bt-force-encryption`（1 次）
- `bt-load-saved-metadata`（1 次）
- `bt-max-peers`（1 次）
- `bt-metadata-only`（1 次）
- `bt-min-crypto-level`（1 次）
- `bt-prioritize-piece`（1 次）
- `bt-remove-unselected-file`（1 次）
- `bt-request-peer-speed-limit`（1 次）
- `bt-require-crypto`（1 次）
- `bt-save-metadata`（1 次）
- `bt-seed-unverified`（1 次）
- `bt-stop-timeout`（1 次）
- `bt-tracker-interval`（1 次）
- `btEnableLpd`（1 次）
- `btExternalIp`（1 次）
- `btForceEncryption`（1 次）
- `btLoadSavedMetadata`（1 次）
- `btMaxPeers`（1 次）
- `btMetadataOnly`（1 次）
- `btMinCryptoLevel`（1 次）
- `btPrioritizePiece`（1 次）
- `btRemoveUnselectedFile`（1 次）
- `btRequestPeerSpeedLimit`（1 次）
- `btRequireCrypto`（1 次）
- `btSaveMetadata`（1 次）
- `btSeedUnverified`（1 次）
- `btStopTimeout`（1 次）
- `btTrackerInterval`（1 次）
- `builtin:magnet-line`（1 次）
- `builtin:multiline-url`（1 次）
- `byte-units`（2 次）
- `candidates`（1 次）
- `check-integrity`（1 次）
- `checkIntegrity`（1 次）
- `checksum`（2 次）
- `conditional-get`（1 次）
- `conditionalGet`（1 次）
- `connect-timeout`（1 次）
- `connectTimeout`（1 次）
- `connections`（1 次）
- `continue`（2 次）
- `count`（1 次）
- `createTorrent`（1 次）
- `createdAt`（1 次）
- `custom`（1 次）
- `dark`（1 次）
- `dashboard`（1 次）
- `dbip-lite`（1 次）
- `decimal`（1 次）
- `default`（1 次）
- `dht-entry-point`（1 次）
- `dht-listen-port`（1 次）
- `dhtEntryPoint`（1 次）
- `dhtListenPort`（1 次）
- `dir`（2 次）
- `directories`（1 次）
- `disable-ipv6`（1 次）
- `disableIpv6`（1 次）
- `disk-cache`（1 次）
- `diskCache`（1 次）
- `document`（2 次）
- `dot`（1 次）
- `down`（1 次）
- `download`（1 次）
- `downloads`（2 次）
- `effective`（1 次）
- `en`（1 次）
- `enable-dht`（1 次）
- `enable-dht6`（1 次）
- `enable-http-keep-alive`（1 次）
- `enable-http-pipelining`（1 次）
- `enable-mmap`（1 次）
- `enable-peer-exchange`（1 次）
- `enableDht`（1 次）
- `enableDht6`（1 次）
- `enableHttpKeepAlive`（1 次）
- `enableHttpPipelining`（1 次）
- `enableMmap`（1 次）
- `enablePeerExchange`（1 次）
- `eta`（1 次）
- `falloc`（2 次）
- `feedback`（1 次）
- `file-allocation`（1 次）
- `file-deletion-mode`（2 次）
- `fileAllocation`（1 次）
- `finishedAt`（1 次）
- `folder`（1 次）
- `follow-metalink`（1 次）
- `follow-torrent`（1 次）
- `followMetalink`（1 次）
- `followTorrent`（1 次）
- `ftp-passwd`（1 次）
- `ftp-user`（1 次）
- `ftpPasswd`（1 次）
- `ftpUser`（1 次）
- `general`（1 次）
- `geoip`（1 次）
- `geom`（1 次）
- `get`（2 次）
- `head`（2 次）
- `head,tail`（2 次）
- `hidden`（1 次）
- `history`（1 次）
- `http-accept-gzip`（1 次）
- `http-no-cache`（1 次）
- `http-passwd`（1 次）
- `http-user`（1 次）
- `httpAcceptGzip`（1 次）
- `httpNoCache`（1 次）
- `httpPasswd`（1 次）
- `httpUser`（1 次）
- `image`（2 次）
- `inorder`（2 次）
- `integration`（1 次）
- `ip-location-db`（1 次）
- `keep-seeding`（2 次）
- `keep-unfinished-download-result`（1 次）
- `keepUnfinishedDownloadResult`（1 次）
- `light`（1 次）
- `listen-port`（1 次）
- `listenPort`（1 次）
- `locale`（2 次）
- `lowest-speed-limit`（1 次）
- `lowestSpeedLimit`（1 次）
- `max-concurrent-downloads`（1 次）
- `max-connection-per-server`（1 次）
- `max-download-limit`（1 次）
- `max-download-result`（1 次）
- `max-file-not-found`（1 次）
- `max-mmap-limit`（1 次）
- `max-resume-failure-tries`（1 次）
- `max-tries`（1 次）
- `max-upload-limit`（1 次）
- `maxConcurrentDownloads`（1 次）
- `maxConnectionPerServer`（1 次）
- `maxDownloadLimit`（1 次）
- `maxDownloadResult`（1 次）
- `maxFileNotFound`（1 次）
- `maxMmapLimit`（1 次）
- `maxResumeFailureTries`（1 次）
- `maxTries`（1 次）
- `maxUploadLimit`（1 次）
- `mediaTools`（1 次）
- `min-split-size`（1 次）
- `minSplitSize`（1 次）
- `name`（1 次）
- `nat`（1 次）
- `natDiagnostics`（1 次）
- `natpmp`（1 次）
- `network`（1 次）
- `no-file-allocation-limit`（1 次）
- `noFileAllocationLimit`（1 次）
- `none`（2 次）
- `notification-badge-style`（2 次）
- `notify-in-app-on-complete`（2 次）
- `notify-in-app-on-error`（2 次）
- `notify-on-complete`（2 次）
- `notify-on-error`（2 次）
- `number`（27 次）
- `off`（1 次）
- `on`（1 次）
- `other`（2 次）
- `password`（2 次）
- `pcp`（1 次）
- `peer-agent`（1 次）
- `peer-id-prefix`（1 次）
- `peerAgent`（1 次）
- `peerIdPrefix`（1 次）
- `permanent`（1 次）
- `plain`（2 次）
- `plugins`（2 次）
- `prealloc`（2 次）
- `progress`（1 次）
- `proxy`（1 次）
- `proxy-method`（1 次）
- `proxyMethod`（1 次）
- `random`（1 次）
- `realtime-chunk-checksum`（1 次）
- `realtimeChunkChecksum`（1 次）
- `reduce-motion`（2 次）
- `referer`（2 次）
- `remote-time`（1 次）
- `remoteTime`（1 次）
- `resume-all-when-app-launched`（2 次）
- `retry-wait`（1 次）
- `retryWait`（1 次）
- `reuse-uri`（1 次）
- `reuseUri`（1 次）
- `rose`（1 次）
- `rpc-listen-port`（1 次）
- `rpc-save-upload-metadata`（1 次）
- `rpcListenPort`（1 次）
- `rpcSaveUploadMetadata`（1 次）
- `seed-ratio`（1 次）
- `seed-time`（1 次）
- `seedRatio`（1 次）
- `seedTime`（1 次）
- `select`（13 次）
- `settings`（1 次）
- `size`（1 次）
- `sources`（1 次）
- `speedLimit`（1 次）
- `split`（2 次）
- `ssh-host-key-md`（1 次）
- `sshHostKeyMd`（1 次）
- `status`（1 次）
- `stream-piece-selector`（1 次）
- `streamPieceSelector`（1 次）
- `switch`（40 次）
- `system`（74 次）
- `tail`（2 次）
- `task-notification`（2 次）
- `teal`（1 次）
- `text`（11 次）
- `theme`（2 次）
- `timeout`（2 次）
- `tracker-max-count`（2 次）
- `tracker-min-success-rate`（2 次）
- `tracker-probe-enabled`（2 次）
- `tracker-sync-interval-hours`（2 次）
- `trackers`（1 次）
- `trash`（1 次）
- `trunc`（2 次）
- `tunnel`（2 次）
- `up`（1 次）
- `updateApp`（1 次）
- `updateTrackers`（1 次）
- `upnp`（1 次）
- `uri-selector`（1 次）
- `uriSelector`（1 次）
- `user`（20 次）
- `user-agent`（1 次）
- `userAgent`（1 次）
- `video`（2 次）
- `violet`（1 次）
- `zh-CN`（1 次）

</details>

## 5. 未使用 key（按前缀分组）

静态视角下未被引用 161 个 key；其中无任何动态/字符串证据 144 个。

### 5.1 未使用且无任何动态/字符串证据

#### `A`（1）

- `A migration is already in progress`

#### `Activate`（1）

- `Activate`

#### `Activated`（1）

- `Activated`

#### `Activity`（1）

- `Activity and notifications are kept for 7 days / 50MB`

#### `App`（1）

- `App behavior, notifications and startup options`

#### `Ask`（1）

- `Ask for confirmation before quitting the app`

#### `BT`（1）

- `BT task`

#### `Backed`（1）

- `Backed up legacy data`

#### `Backing`（1）

- `Backing up legacy data`

#### `Built-in`（1）

- `Built-in plugins`

#### `Cancel`（1）

- `Cancel migration`

#### `Checkpoint`（1）

- `Checkpoint import is unavailable; affected tasks restart from scratch.`

#### `Choose`（2）

- `Choose the tray icon color that matches your desktop`
- `Choose whether closing the main window hides it to the tray or quits the app`

#### `Cleanup`（1）

- `Cleanup failed`

#### `Clear`（2）

- `Clear all completed, failed, and removed task records? Downloaded files will be kept. This cannot be undone.`
- `Clear all notifications? This cannot be undone.`

#### `Close`（1）

- `Close button behavior`

#### `Collapse`（1）

- `Collapse group`

#### `Confirm`（3）

- `Confirm before exit`
- `Confirm legacy task migration`
- `Confirm uninstall`

#### `Copy`（1）

- `Copy error message`

#### `Dark`（1）

- `Dark icon`

#### `Declared`（1）

- `Declared network scopes`

#### `Default`（1）

- `Default legacy data directory not found; enter the path manually`

#### `Delete`（2）

- `Delete "{0}" and its local files? Files will be moved to trash or deleted permanently according to settings.`
- `Delete {0} tasks and their local files? Files will be moved to trash or deleted permanently according to settings.`

#### `Deleted`（1）

- `Deleted after import`

#### `Desktop`（1）

- `Desktop integration`

#### `Detect`（1）

- `Detect and scan`

#### `Detection`（1）

- `Detection failed`

#### `Directory`（1）

- `Directory:`

#### `Download`（1）

- `Download engine not ready`

#### `Enter`（1）

- `Enter the legacy data directory`

#### `Example`（1）

- `Example: C:\\Users\\you\\AppData\\Roaming\\Motrix`

#### `Existing`（2）

- `Existing files need verification`
- `Existing progress will be kept`

#### `Expand`（1）

- `Expand group`

#### `External`（1）

- `External plugins can contain declarative rules or QuickJS sandbox scripts. Scripts run without Node.js, file system, network or child process access unless a declared capability is granted.`

#### `Failed`（2）

- `Failed to get retry parameters`
- `Failed to uninstall remote plugin`

#### `File`（1）

- `File selection required`

#### `Find`（1）

- `Find default location`

#### `HTTP`（1）

- `HTTP task`

#### `Hardware`（1）

- `Hardware acceleration changes take effect after restarting the app.`

#### `Import`（3）

- `Import completed`
- `Import interrupted`
- `Import task not found`

#### `Importable`（1）

- ` / Importable`

#### `Imported`（2）

- `Imported`
- `Imported tasks stay paused and do not start automatically; activate them one by one after checking the files.`

#### `Importing`（1）

- `Importing tasks`

#### `In-place`（1）

- `In-place activation unavailable`

#### `Install`（1）

- `Install plugins from a remote HTTPS index. Only signed packages are accepted.`

#### `Invalid`（3）

- `Invalid record`
- `Invalid request parameters`
- `Invalid selected entry`

#### `Legacy`（4）

- ` · Legacy app is still running`
- `Legacy data exceeds the size limit`
- `Legacy migration`
- `Legacy task migration`

#### `Light`（1）

- `Light icon`

#### `Magnet`（1）

- `Magnet task`

#### `Migration`（4）

- `Migration cancelled; unprocessed items were not imported.`
- `Migration interrupted; unprocessed items were marked as failed. Scan again and retry.`
- `Migration progress`
- `Migration record not found`

#### `Minimize`（2）

- `Minimize the main window after launch`
- `Minimize to tray`

#### `Missing`（1）

- `Missing torrent metadata`

#### `Multiple`（1）

- `Multiple mirrors are incompatible with request settings`

#### `Needs`（1）

- `Needs fixing`

#### `No`（4）

- `No complete legacy data files found`
- `No legacy tasks can be migrated`
- `No tasks scanned yet. Choose the legacy data directory and click "Detect and scan".`
- `No.`

#### `Not`（1）

- `Not selected`

#### `Open`（1）

- `Open {0}`

#### `Operation`（1）

- `Operation failed; please try again`

#### `Output`（1）

- `Output:`

#### `PCP`（3）

- `PCP (currently unavailable)`
- `PCP is currently unavailable; diagnostics rely on UPnP/NAT-PMP capabilities.`
- `PCP is not implemented; selecting PCP falls back to UPnP/NAT-PMP.`

#### `Please`（1）

- `Please choose the source again`

#### `Processed`（1）

- `Processed`

#### `Protocol`（1）

- `Protocol registration is unavailable in this runtime`

#### `Quit`（1）

- `Quit the app`

#### `Re-download`（1）

- `Re-download required`

#### `Ready`（1）

- `Ready to submit`

#### `Remove`（2）

- `Remove "{0}"? Downloaded files will not be deleted.`
- `Remove selected tasks and delete files`

#### `Request`（2）

- `Request options:`
- `Request settings will be reused`

#### `Required`（1）

- `Required permissions`

#### `Restart`（1）

- `Restart required`

#### `Retry`（1）

- `Retry media download`

#### `Scan`（1）

- `Scan again`

#### `Select`（1）

- `Select legacy data directory`

#### `Selected`（1）

- `Selected files:`

#### `Show`（2）

- `Show overall download progress on the dock or taskbar icon`
- `Show the current download speed in the tray`

#### `Skipped`（1）

- `Skipped {0} links already in the queue`

#### `Some`（1）

- `Some options were ignored`

#### `Start`（2）

- `Start migration`
- `Start minimized`

#### `Startup`（1）

- `Startup and window`

#### `Supports`（1）

- `Supports HTTP / HTTPS / FTP / magnet links, one task per line`

#### `Takes`（1）

- `Takes effect after the app restarts`

#### `Target`（1）

- `Target path conflict`

#### `Task`（1）

- `Task preflight`

#### `The`（12）

- `The backup directory is unsafe`
- `The directory must contain user.json, system.json and download.session. Only these three files and referenced torrent files inside the directory are read; no other paths are accessed.`
- `The legacy app is still running; close it first`
- `The pairing code expires in`
- `The preflight expired; please scan again`
- `The source changed`
- `The source changed during scanning`
- `The source changed; please scan again`
- `The source contains unsafe files or links`
- `The target path conflicts with an existing file`
- `The target path is unsafe`
- `The task is no longer valid`

#### `Too`（1）

- `Too many sources`

#### `Torrent`（2）

- `Torrent metadata required`
- `Torrent {0} is already in the download queue; do not add it again`

#### `Total`（1）

- ` / Total`

#### `Tray`（1）

- `Tray speed indicator`

#### `Unknown`（1）

- `Unknown task`

#### `Unprocessed`（1）

- `Unprocessed`

#### `Unregister`（1）

- `Unregister removes yuna://, magnet:, mo:// and motrix:// registrations.`

#### `Unsafe`（1）

- `Unsafe path`

#### `Will`（1）

- `Will import`

#### `Yuan`（1）

- `Yuan Platform · Download Center`

#### `and`（1）

- `and`

#### `attempts`（1）

- `attempts.`

#### `importable`（1）

- `, {0} importable`

#### `imported`（1）

- `, imported`

#### `issues`（1）

- `issues not shown`

#### `items`（1）

- `items; the remaining entries are unaffected`

#### `lines`（1）

- `lines`

#### `seconds`（1）

- `seconds before it expires; at most`

#### `tasks`（1）

- `tasks and create a backup. Imported tasks stay paused, do not start automatically and do not overwrite existing files.`

#### `v1`（1）

- `v1 runs only built-in trusted plugins. The capability bridge exposes logging, app info, localization, storage, metadata and in-app notifications only; plugins cannot access the file system, network or child processes directly.`

### 5.2 未使用但存在动态/字符串证据

#### `A`（2）

- `A task for the same link is already in the download queue.`（动态强候选、源码同文字面量）
- `A task for the same torrent is already in the download queue.`（动态强候选、源码同文字面量）

#### `Cancelled`（1）

- `Cancelled`（动态强候选、源码同文字面量）

#### `Chrome`（1）

- `Chrome Web Store`（动态弱候选、源码同文字面量）

#### `Directory`（1）

- `Directory`（动态弱候选、源码同文字面量）

#### `Dock`（1）

- `Dock/taskbar progress`（源码同文字面量）

#### `Firefox`（1）

- `Firefox Add-ons`（动态弱候选、源码同文字面量）

#### `Hardware`（1）

- `Hardware acceleration`（源码同文字面量）

#### `Import`（1）

- `Import failed`（源码同文字面量）

#### `Microsoft`（1）

- `Microsoft Edge Add-ons`（动态弱候选、源码同文字面量）

#### `None`（1）

- `None`（源码同文字面量）

#### `Restart`（1）

- `Restart failed`（源码同文字面量）

#### `Simplified`（1）

- `Simplified Chinese`（动态弱候选、源码同文字面量）

#### `Skipped`（1）

- `Skipped`（源码同文字面量）

#### `The`（1）

- `The same torrent exists in the target directory with a different file selection.`（动态强候选、源码同文字面量）

#### `Tray`（1）

- `Tray icon theme`（源码同文字面量）

#### `URL`（1）

- `URL`（动态弱候选、源码同文字面量）

## 6. 静态使用模块分布

| 模块 | 引用 key 数 | 引用点 |
| --- | --- | --- |
| components | 2 | 2 |
| components/AddTaskDialog | 117 | 153 |
| components/EngineDiagnosticsDialog | 40 | 61 |
| components/Shell | 3 | 3 |
| components/Sidebar | 15 | 16 |
| components/WindowDrop | 4 | 4 |
| components/ui | 7 | 7 |
| i18n | 3 | 3 |
| onboarding | 15 | 16 |
| pages/CreateTorrent | 31 | 33 |
| pages/Dashboard | 121 | 150 |
| pages/Downloads | 438 | 645 |
| pages/Integration | 138 | 162 |
| pages/Notifications | 26 | 51 |
| pages/Plugins | 207 | 320 |
| pages/Settings | 524 | 603 |
| pages/Trackers | 75 | 91 |
| providers | 1 | 1 |

## 7. 风险说明

- 静态扫描无法覆盖运行时拼接 key、后端下发 key、数据驱动标签等场景；“未使用”不等于“可安全删除”。
- `localized()` 会翻译对象中的全部字符串值，部分枚举/技术值不在字典中属于预期行为，不应仅凭未登记字面量删除或新增 key。
- 测试代码引用的 key 同样计入静态使用；删除仅在测试中出现的 key 仍可能导致测试失败。
- 动态强候选来自本地/导入常量表，弱候选来自属性名启发式，两者都存在误报可能；清理前必须人工核对。
- 源码同文字面量证据只表示 key 以普通字符串出现，不能证明运行时一定调用 `t()`。

## 8. 仍缺的清理动作

1. 人工复核 `5.1` 中 144 个无证据 key：先在 `src/renderer`、`src/server/web` 和文档中全文检索 key 文本，确认无运行时数据或模板拼接后再进入删除评审。
2. 逐条处理 `3` 中 2 个待人工确认动态用法：能改为显式 key 的改为显式 key，能收敛到常量表的补充类型约束，并重新运行本报告。
3. 处理 `4` 中 25 个生产 `t()` 未登记字面量，确认是补字典还是修正调用。
4. 清理候选明确后，按前缀分组分批删除，并确认 `messages.en.ts` 的自动派生仍正常；每批删除后重新运行 `pnpm run i18n:usage`，确认覆盖率与未使用清单稳定。
5. 不要依据本报告直接批量删除字典 key；本次任务只产出工具与报告，未修改业务代码、字典或 backlog。
