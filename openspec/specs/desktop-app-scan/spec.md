## Requirements

### Requirement: 多来源扫描桌面应用
系统 SHALL 从用户桌面、公共桌面、用户开始菜单、公共开始菜单四个来源扫描 `.lnk` 快捷方式，合并去重后返回应用列表。

#### Scenario: 扫描四个来源并合并
- **WHEN** 触发扫描
- **THEN** 结果包含用户桌面与公共桌面的 `.lnk`（仅顶层），以及用户开始菜单与公共开始菜单 `Programs` 下的 `.lnk`（递归全部子目录）
- **THEN** 同一 `.lnk` 文件（`lnkPath`）唯一去重
- **THEN** 同一应用（`targetPath` 相同）同时存在于桌面与开始菜单时，仅保留桌面来源项，开始菜单仅补漏不在桌面的应用

#### Scenario: 桌面路径支持 OneDrive 重定向
- **WHEN** 注册表 `User Shell Folders` 的 `Desktop` 值指向 OneDrive 目录
- **THEN** 用户桌面来源使用该重定向后的实际路径而非 `os.homedir()/Desktop`

#### Scenario: 公共桌面使用系统变量
- **WHEN** 解析公共桌面路径
- **THEN** 使用 `%PUBLIC%/Desktop` 解析结果，而非硬编码 `C:\Users\Public\Desktop`

### Requirement: 扫描结果签名缓存
系统 SHALL 持久化扫描结果与来源签名，启动时签名一致则直接复用缓存，不重复执行 lnk 解析与图标提取。

#### Scenario: 签名一致复用缓存
- **WHEN** 启动时各来源目录的 `.lnk` 文件清单（路径 + mtime）与缓存签名一致
- **THEN** 直接返回缓存中的富化结果（含 iconPath/targetPath），不解析 lnk、不提取图标

#### Scenario: 签名不一致增量同步
- **WHEN** 目录清单与缓存签名不一致
- **THEN** 仅对新增/变更的 `.lnk` 执行解析与图标提取，未变化项复用缓存
- **THEN** 更新缓存结果与来源签名

#### Scenario: 首次扫描全量构建缓存
- **WHEN** 无缓存或缓存为空
- **THEN** 对全部 `.lnk` 执行解析与图标提取，写入缓存与签名

### Requirement: 并发解析与图标提取
系统 SHALL 以有界并发方式执行 lnk 解析与图标提取，且目录读取使用异步 API，不阻塞主进程事件循环。

#### Scenario: 目录读取异步化
- **WHEN** 扫描来源目录
- **THEN** 使用 `fs.promises` 异步读取，不在主进程同步阻塞

#### Scenario: 有界并发提取
- **WHEN** 存在多个待解析 `.lnk`
- **THEN** 解析与图标提取以有界并发池执行（默认并发数 4~6），串行处理被移除

#### Scenario: 进度回调
- **WHEN** 批量提取进行中
- **THEN** 可选 `onProgress` 回调被周期性调用，携带 `done/total/currentName`
- **THEN** 未传入回调时行为与旧版一致（向后兼容）

### Requirement: 扫描进度上报与开机门控
系统 SHALL 通过 IPC 向渲染进程推送扫描进度，并在全部扫描与 PNG 生成完成后允许进入桌面。

#### Scenario: 进度事件推送
- **WHEN** 扫描/图标提取进行中
- **THEN** 主进程通过 `desktop-lnk-scan-progress` 通道推送 `{ status, phase, done, total, percent, currentName }`

#### Scenario: 渲染侧拉取当前状态
- **WHEN** 渲染进程挂载开机画面
- **THEN** 可通过 `invoke` 拉取当前扫描状态（含已完成状态），避免漏订阅 `done` 事件

#### Scenario: 完成后进入桌面
- **WHEN** 扫描与 PNG 生成全部完成
- **THEN** 渲染进程收到 `done` 后触发 `WALLBOOTED` 进入桌面

#### Scenario: 失败与超时兜底
- **WHEN** 扫描报错或超过 20 秒未完成
- **THEN** 渲染进程强制触发 `WALLBOOTED`，不阻塞进入桌面
- **THEN** dev 模式与重启/关机动画流程不受影响