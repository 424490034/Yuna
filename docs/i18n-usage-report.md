# Download Files i18n Key Usage Report

> 本报告由 `pnpm run i18n:usage` 生成，内容稳定可复现，请勿手工编辑。
> 生成脚本：`scripts/i18n-usage.ts`。
> 字典：`src/renderer/src/features/downloadFiles/i18n/messages.zh-CN.ts`。
> 扫描范围：`src/renderer/**/*.ts`、`src/renderer/**/*.tsx`。
> 补充登记：`src/shared/download/commandCatalog.ts` 中经 `t(command.title)`、`t(command.description)` 渲染的标题与描述。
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
| 字典 key 总数 | 1836 | 100.0% |
| 静态引用 key（生产代码） | 1796 | 97.8% |
| 静态引用 key（测试代码） | 100 | 5.4% |
| 静态引用 key（合计去重） | 1796 | 97.8% |
| 补充登记 key（外部常量） | 36 | 2.0% |
| 动态强候选 key | 30 | 1.6% |
| 动态弱候选 key | 206 | 11.2% |
| 源码同文字面量证据 key | 1806 | 98.4% |
| 未使用 key（静态视角） | 40 | 2.2% |
| 未使用且无任何证据 key | 0 | 0.0% |
| 覆盖率（静态） | - | 97.8% |
| 覆盖率（静态+动态强候选） | - | 98.8% |
| 覆盖率（静态+动态弱候选） | - | 99.3% |
| 覆盖率（含源码字面量证据） | - | 100.0% |

- 扫描文件：生产 3508 个，测试 711 个。
- t/localized 调用点：2236 个。
- 字典重复 key：0 个。

## 3. 动态 / 待人工确认用法

| 位置 | API | 表达式 | 分类 | 证据 | 候选 key |
| --- | --- | --- | --- | --- | --- |
| src/renderer/src/features/downloadFiles/commands/CommandPalette.tsx:217 | t | `item.command.title` | 属性访问（弱候选） | weak | `About`、`Advanced`、`Appearance`、`Basics`、`Behavior`、`Download`、`Download directories`、`Engine RPC`、`Files`、`General`、`GeoIP database`、`Keyboard shortcuts` 等 26 个 |
| src/renderer/src/features/downloadFiles/commands/CommandPalette.tsx:219 | t | `getCommandScopeLabel(item.command.scope)` | 函数返回值 | manual | - |
| src/renderer/src/features/downloadFiles/commands/CommandPalette.tsx:220 | t | `item.command.description` | 属性访问（弱候选） | weak | - |
| src/renderer/src/features/downloadFiles/commands/ShortcutsHelpDialog.tsx:126 | t | `getCommandScopeLabel(scope)` | 函数返回值 | manual | - |
| src/renderer/src/features/downloadFiles/commands/ShortcutsHelpDialog.tsx:134 | t | `command.title` | 属性访问（弱候选） | weak | `About`、`Advanced`、`Appearance`、`Basics`、`Behavior`、`Download`、`Download directories`、`Engine RPC`、`Files`、`General`、`GeoIP database`、`Keyboard shortcuts` 等 26 个 |
| src/renderer/src/features/downloadFiles/commands/ShortcutsHelpDialog.tsx:135 | t | `command.description` | 属性访问（弱候选） | weak | - |
| src/renderer/src/features/downloadFiles/components/AddTaskDialog/StructuredLineEditor.tsx:86 | t | `ERROR_MESSAGES[validation.code]` | 对象索引（可解析常量表） | strong | `Enter a header as Name: value`、`Header name is invalid; use Name: value`、`Invalid download link` |
| src/renderer/src/features/downloadFiles/components/AddTaskDialog/TaskConflictDialog.tsx:109 | t | `REASON_MESSAGES[conflict.reason]` | 对象索引（可解析常量表） | strong | `A task for the same link is already in the download queue.`、`A task for the same torrent is already in the download queue.`、`The same torrent exists in the target directory with a different file selection.` |
| src/renderer/src/features/downloadFiles/components/AddTaskDialog/UrlPreflightPanel.tsx:81 | t | `PREFLIGHT_ERROR_MESSAGES[code]` | 对象索引（可解析常量表） | strong | `Invalid download link`、`Links with credentials are not preflighted`、`Preflight request failed`、`Preflight request timed out`、`Preflight supports HTTP/HTTPS links only`、`Private network links are not preflighted`、`Select a target directory to preview file conflicts`、`The target directory is invalid`、`The target directory is not allowed`、`The target directory must be an absolute path` |
| src/renderer/src/features/downloadFiles/pages/CreateTorrent/utils.ts:12 | localized | `...[16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384].map((kib) => ({ value: String(kib * 1024), label: \`${kib} KiB\`, }))` | localized 展开表达式（未识别） | manual | - |
| src/renderer/src/features/downloadFiles/pages/Dashboard/components/tiles/DashboardTaskRow.tsx:199 | t | `ACTION_LABELS[action]` | 对象索引（可解析常量表） | strong | `Pause`、`Resume`、`Retry` |
| src/renderer/src/features/downloadFiles/pages/Dashboard/components/tiles/DashboardTaskRow.tsx:200 | t | `ACTION_LABELS[action]` | 对象索引（可解析常量表） | strong | `Pause`、`Resume`、`Retry` |
| src/renderer/src/features/downloadFiles/pages/Downloads/components/Inspector/components/ActivityChart.tsx:118 | t | `option.labelKey` | 属性访问（弱候选） | weak | `All samples`、`Recent 1 min`、`Recent 2 min` |
| src/renderer/src/features/downloadFiles/pages/Downloads/components/MediaTaskPanel.tsx:301 | t | `MEDIA_STATUS_LABELS[task.status]` | 对象索引（可解析常量表） | strong | `Cancelled`、`Completed`、`Downloading`、`Failed`、`Paused`、`Queued` |
| src/renderer/src/features/downloadFiles/pages/Downloads/components/RetryParamsForm.tsx:29 | t | `field.label` | 属性访问（弱候选） | weak | `Absolute date and time`、`Accent color`、`Accept GZip`、`Adaptive`、`All`、`All types`、`Allow overwrite`、`Amber`、`App update`、`Archive`、`Audio`、`Auto` 等 180 个 |
| src/renderer/src/features/downloadFiles/pages/Downloads/hooks/__tests__/useMagnetMetadataSelection.test.tsx:173 | t | `reasonText` | 动态标识符（未识别） | manual | - |
| src/renderer/src/features/downloadFiles/pages/Integration/components/ExtensionCaptureCard.tsx:155 | t | `store.label` | 属性访问（弱候选） | weak | `Absolute date and time`、`Accent color`、`Accept GZip`、`Adaptive`、`All`、`All types`、`Allow overwrite`、`Amber`、`App update`、`Archive`、`Audio`、`Auto` 等 180 个 |
| src/renderer/src/features/downloadFiles/pages/Settings/components/ShortcutSettingsPanel.tsx:122 | t | `DOWNLOAD_COMMAND_MAP[result.conflictId]?.title ?? result.conflictId` | 动态表达式（BinaryExpression） | manual | - |
| src/renderer/src/features/downloadFiles/pages/Settings/components/ShortcutSettingsPanel.tsx:173 | t | `getCommandScopeLabel(scope)` | 函数返回值 | manual | - |
| src/renderer/src/features/downloadFiles/pages/Settings/components/ShortcutSettingsPanel.tsx:181 | t | `command.title` | 属性访问（弱候选） | weak | `About`、`Advanced`、`Appearance`、`Basics`、`Behavior`、`Download`、`Download directories`、`Engine RPC`、`Files`、`General`、`GeoIP database`、`Keyboard shortcuts` 等 26 个 |
| src/renderer/src/features/downloadFiles/pages/Settings/components/ShortcutSettingsPanel.tsx:182 | t | `command.description` | 属性访问（弱候选） | weak | - |
| src/renderer/src/features/downloadFiles/pages/Settings/components/SystemNotificationStatusCard.tsx:110 | t | `AUTHORIZATION_KEYS[capability.authorization]` | 对象索引（可解析常量表） | strong | `Authorized`、`Denied`、`Not determined`、`Provisional`、`Unknown`、`Unsupported` |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:177 | localized | `DOWNLOAD_LOCALES.map((locale) => ({ label: locale.nativeLabel, value: locale.value, }))` | localized 参数非字面量：函数返回值 | manual | - |

### 补充登记的外部常量 key

以下 key 由外部常量定义，但在渲染层通过 `t()` 输出，静态扫描主流程无法直接识别，已按来源补充登记。

| 来源 | key |
| --- | --- |
| src/shared/download/commandCatalog.ts:7 | `New task` |
| src/shared/download/commandCatalog.ts:8 | `Open the new download dialog` |
| src/shared/download/commandCatalog.ts:17 | `Open torrent file` |
| src/shared/download/commandCatalog.ts:18 | `Open the new download dialog on the torrent tab` |
| src/shared/download/commandCatalog.ts:27 | `Open download center` |
| src/shared/download/commandCatalog.ts:28 | `Show the download list` |
| src/shared/download/commandCatalog.ts:37 | `Open settings` |
| src/shared/download/commandCatalog.ts:38 | `Show download center settings` |
| src/shared/download/commandCatalog.ts:47 | `Toggle task inspector` |
| src/shared/download/commandCatalog.ts:48 | `Show or hide the task details inspector` |
| src/shared/download/commandCatalog.ts:57 | `Select all visible tasks` |
| src/shared/download/commandCatalog.ts:58 | `Select every task currently visible in the list` |
| src/shared/download/commandCatalog.ts:67 | `Toggle sidebar` |
| src/shared/download/commandCatalog.ts:68 | `Collapse or expand the application sidebar` |
| src/shared/download/commandCatalog.ts:77 | `Command palette` |
| src/shared/download/commandCatalog.ts:78 | `Search and run download center commands` |
| src/shared/download/commandCatalog.ts:87 | `Keyboard shortcuts` |
| src/shared/download/commandCatalog.ts:88 | `View and customize keyboard shortcuts` |
| src/shared/download/commandCatalog.ts:97 | `Pause task` |
| src/shared/download/commandCatalog.ts:98 | `Pause the focused download task` |
| src/shared/download/commandCatalog.ts:107 | `Resume task` |
| src/shared/download/commandCatalog.ts:108 | `Resume the focused download task` |
| src/shared/download/commandCatalog.ts:117 | `Retry task` |
| src/shared/download/commandCatalog.ts:118 | `Retry the focused failed download` |
| src/shared/download/commandCatalog.ts:127 | `Seed again` |
| src/shared/download/commandCatalog.ts:128 | `Start seeding the focused completed torrent again` |
| src/shared/download/commandCatalog.ts:137 | `Stop seeding` |
| src/shared/download/commandCatalog.ts:138 | `Stop seeding the focused torrent` |
| src/shared/download/commandCatalog.ts:147 | `Copy task link` |
| src/shared/download/commandCatalog.ts:148 | `Copy the focused task download links` |
| src/shared/download/commandCatalog.ts:157 | `Open task folder` |
| src/shared/download/commandCatalog.ts:158 | `Open the focused task download directory` |
| src/shared/download/commandCatalog.ts:167 | `Remove task` |
| src/shared/download/commandCatalog.ts:168 | `Remove the focused task record` |
| src/shared/download/commandCatalog.ts:177 | `Remove task and files` |
| src/shared/download/commandCatalog.ts:178 | `Remove the focused task record and its local files` |

## 4. 未登记字面量

`t()` 的字面量未登记通常意味着 key 拼写错误或字典缺项；`localized()` 的未登记值可能是枚举/ID/语言码等技术值，需人工判断是否需要登记。

### 4.1 t() 未登记字面量（1）

| 位置 | 字面量 | 测试 |
| --- | --- | --- |
| src/renderer/src/features/downloadFiles/i18n/__tests__/i18n.test.tsx:113 | `Unmapped key` | 是 |

### 4.2 localized() 未登记 UI 文案（13）

| 位置 | 字面量 | 测试 |
| --- | --- | --- |
| src/renderer/src/features/downloadFiles/pages/Dashboard/constants.ts:40 | `NAT` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/constants.ts:52 | `Hash, HMAC, encode and generate random bytes` | 否 |
| src/renderer/src/features/downloadFiles/pages/Plugins/constants.ts:53 | `Probe and process local media with the host FFmpeg binary; outputs stay in plugin temporary storage` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/components/NatSettingsPanel.tsx:34 | `UPnP` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/components/NatSettingsPanel.tsx:35 | `NAT-PMP` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/components/NatSettingsPanel.tsx:36 | `PCP` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:91 | `Download behavior, notifications and task options` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:314 | `BitTorrent` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:345 | `Peer Agent` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:377 | `HTTP` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:404 | `FTP / SSH` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:482 | `User-Agent` | 否 |
| src/renderer/src/features/downloadFiles/pages/Settings/constants.ts:483 | `Referer` | 否 |

### 4.3 localized() 未登记技术值（512 个引用点，270 个唯一值）

以下值通常是枚举、ID、路径或语言码，`localized()` 会原样回退；默认不视为字典缺项，需人工判断。

<details>
<summary>展开查看 270 个技术值</summary>

- `1`（1 次）
- `12`（1 次）
- `24`（1 次）
- `6`（1 次）
- `about`（1 次）
- `absolute`（1 次）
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
- `date-display`（2 次）
- `dbip-lite`（1 次）
- `dbip-mmdb`（1 次）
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
- `notification-badge-style`（2 次）
- `notification-quiet-hours-enabled`（2 次）
- `notification-quiet-hours-end`（2 次）
- `notification-quiet-hours-start`（2 次）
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
- `relative`（1 次）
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
- `select`（14 次）
- `settings`（1 次）
- `shortcuts`（1 次）
- `size`（1 次）
- `sources`（1 次）
- `speed-effect`（2 次）
- `speedLimit`（1 次）
- `split`（2 次）
- `ssh-host-key-md`（1 次）
- `sshHostKeyMd`（1 次）
- `status`（1 次）
- `stream-piece-selector`（1 次）
- `streamPieceSelector`（1 次）
- `switch`（42 次）
- `system`（74 次）
- `tail`（2 次）
- `task-notification`（2 次）
- `teal`（1 次）
- `text`（11 次）
- `theme`（2 次）
- `time`（2 次）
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
- `user`（25 次）
- `user-agent`（1 次）
- `userAgent`（1 次）
- `video`（2 次）
- `violet`（1 次）

</details>

## 5. 未使用 key（按前缀分组）

静态视角下未被引用 40 个 key；其中无任何动态/字符串证据 0 个。

### 5.1 未使用且无任何动态/字符串证据

没有无证据的未使用 key。

### 5.2 未使用但存在动态/字符串证据

#### `A`（2）

- `A task for the same link is already in the download queue.`（动态强候选、源码同文字面量）
- `A task for the same torrent is already in the download queue.`（动态强候选、源码同文字面量）

#### `All`（1）

- `All samples`（动态弱候选、源码同文字面量）

#### `Authorized`（1）

- `Authorized`（动态强候选、源码同文字面量）

#### `Cancelled`（1）

- `Cancelled`（动态强候选、源码同文字面量）

#### `Chrome`（1）

- `Chrome Web Store`（动态弱候选、源码同文字面量）

#### `Directory`（1）

- `Directory`（动态弱候选、源码同文字面量）

#### `Dock`（1）

- `Dock/taskbar progress`（源码同文字面量）

#### `Downloads`（1）

- `Downloads`（源码同文字面量）

#### `English`（1）

- `English`（动态弱候选、源码同文字面量）

#### `Enter`（1）

- `Enter a header as Name: value`（动态强候选、源码同文字面量）

#### `Firefox`（1）

- `Firefox Add-ons`（动态弱候选、源码同文字面量）

#### `Hardware`（1）

- `Hardware acceleration`（源码同文字面量）

#### `Import`（1）

- `Import failed`（源码同文字面量）

#### `Invalid`（1）

- `Invalid download link`（动态强候选、源码同文字面量）

#### `Links`（1）

- `Links with credentials are not preflighted`（动态强候选、源码同文字面量）

#### `Microsoft`（1）

- `Microsoft Edge Add-ons`（动态弱候选、源码同文字面量）

#### `None`（1）

- `None`（源码同文字面量）

#### `Not`（1）

- `Not determined`（动态强候选、源码同文字面量）

#### `Preflight`（3）

- `Preflight request failed`（动态强候选、源码同文字面量）
- `Preflight request timed out`（动态强候选、源码同文字面量）
- `Preflight supports HTTP/HTTPS links only`（动态强候选、源码同文字面量）

#### `Private`（1）

- `Private network links are not preflighted`（动态强候选、源码同文字面量）

#### `Provisional`（1）

- `Provisional`（动态强候选、源码同文字面量）

#### `Recent`（2）

- `Recent 1 min`（动态弱候选、源码同文字面量）
- `Recent 2 min`（动态弱候选、源码同文字面量）

#### `Restart`（1）

- `Restart failed`（源码同文字面量）

#### `Select`（1）

- `Select a target directory to preview file conflicts`（动态强候选、源码同文字面量）

#### `Simplified`（1）

- `Simplified Chinese`（源码同文字面量）

#### `Task`（1）

- `Task`（源码同文字面量）

#### `The`（4）

- `The same torrent exists in the target directory with a different file selection.`（动态强候选、源码同文字面量）
- `The target directory is invalid`（动态强候选、源码同文字面量）
- `The target directory is not allowed`（动态强候选、源码同文字面量）
- `The target directory must be an absolute path`（动态强候选、源码同文字面量）

#### `Tray`（1）

- `Tray icon theme`（源码同文字面量）

#### `URL`（1）

- `URL`（动态弱候选、源码同文字面量）

#### `hour`（1）

- `{0} hour`（源码同文字面量）

#### `hours`（1）

- `{0} hours`（源码同文字面量）

#### `minute`（1）

- `{0} minute`（源码同文字面量）

#### `minutes`（1）

- `{0} minutes`（源码同文字面量）

## 6. 静态使用模块分布

| 模块 | 引用 key 数 | 引用点 |
| --- | --- | --- |
| commands | 8 | 12 |
| components | 2 | 2 |
| components/AddTaskDialog | 141 | 183 |
| components/EngineDiagnosticsDialog | 40 | 61 |
| components/Shell | 3 | 3 |
| components/Sidebar | 16 | 17 |
| components/WindowDrop | 4 | 4 |
| components/ui | 7 | 7 |
| i18n | 3 | 3 |
| onboarding | 16 | 17 |
| pages/CreateTorrent | 34 | 37 |
| pages/Dashboard | 124 | 155 |
| pages/Downloads | 489 | 728 |
| pages/Integration | 168 | 204 |
| pages/Notifications | 26 | 52 |
| pages/Plugins | 225 | 342 |
| pages/Settings | 578 | 667 |
| pages/Trackers | 77 | 94 |
| providers | 1 | 1 |
| shared/download | 36 | 36 |

## 7. 风险说明

- 静态扫描无法覆盖运行时拼接 key、后端下发 key、数据驱动标签等场景；“未使用”不等于“可安全删除”。
- `localized()` 会翻译对象中的全部字符串值，部分枚举/技术值不在字典中属于预期行为，不应仅凭未登记字面量删除或新增 key。
- 测试代码引用的 key 同样计入静态使用；删除仅在测试中出现的 key 仍可能导致测试失败。
- 动态强候选来自本地/导入常量表，弱候选来自属性名启发式，两者都存在误报可能；清理前必须人工核对。
- 源码同文字面量证据只表示 key 以普通字符串出现，不能证明运行时一定调用 `t()`。

## 8. 仍缺的清理动作

1. 人工复核 `5.1` 中 0 个无证据 key：先在 `src/renderer`、`src/server/web` 和文档中全文检索 key 文本，确认无运行时数据或模板拼接后再进入删除评审。
2. 逐条处理 `3` 中 7 个待人工确认动态用法：能改为显式 key 的改为显式 key，能收敛到常量表的补充类型约束，并重新运行本报告。
3. 处理 `4` 中 0 个生产 `t()` 未登记字面量，确认是补字典还是修正调用。
4. 清理候选明确后，按前缀分组分批删除，并确认 `messages.en.ts` 的自动派生仍正常；每批删除后重新运行 `pnpm run i18n:usage`，确认覆盖率与未使用清单稳定。
5. 不要依据本报告直接批量删除字典 key；删除或重命名后必须重新运行本报告，确认覆盖率与未使用清单稳定。
