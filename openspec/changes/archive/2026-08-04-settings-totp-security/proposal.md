## Why

TOTP 鉴权后端已实现（绑定管理、验证、Session），但系统设置中缺少「安全」入口来管理 TOTP 绑定。用户需要在设置界面完成绑定的新增、验证和删除操作，才能实际启用外部访问 TOTP 鉴权能力。

## What Changes

- **新增「外部访问安全」设置项**：在 `settingsData/Apps.ts` 参考乐享AI新增「外部访问安全」配置项（TileApp + menuKey + childMenu 结构）
- **新增 SettingsMenuKeys.Security 键**：注册安全设置菜单
- **新增安全设置页面**：`features/settings/pages/Security/`，参考 `BuiltinShortcutInlineCard.tsx` 的 tile 卡片风格
- **模块化组件**：
  - `TotpBindList` — 已绑定用户列表
  - `TotpBindPopover` — 新增绑定（二维码采用 Popover 展示，不占用页面位置）
  - `TotpVerifyModal` — 验证已绑定用户（输入验证码测试工具是否正常）
  - `TotpDeleteConfirm` — 删除绑定确认
- **操作按钮采用 icon 方式**（验证/删除等）

## Capabilities

### New Capabilities
- `settings-totp-security`: 系统设置安全页面的 TOTP 绑定管理 UI，包含绑定列表、新增绑定、验证、删除

### Modified Capabilities
<!-- 无现有 spec 变更 -->

## Impact

- **修改文件**：
  - `src/renderer/src/consts/settingsData/Apps.ts` — 新增「安全」配置项
  - `src/renderer/src/consts/settingsData/SettingsMenuKeys.ts` — 新增 Security 键
  - `src/renderer/src/features/settings/pages/index.tsx` — 注册安全页面
- **新增文件**：
  - `src/renderer/src/features/settings/pages/Security/index.tsx` — 安全设置页面入口
  - `src/renderer/src/features/settings/pages/Security/components/TotpBindList.tsx` — 绑定列表
  - `src/renderer/src/features/settings/pages/Security/components/TotpBindModal.tsx` — 新增绑定
  - `src/renderer/src/features/settings/pages/Security/components/TotpVerifyModal.tsx` — 验证绑定
  - `src/renderer/src/features/settings/pages/Security/styles.ts` — 样式定义
- **复用**：`apis/totp`（useTotpCreateBind/useTotpVerifyBind/useTotpBinds/useTotpDeleteBind）、`useTotpAuth`、`useMessage`、`components/Form`、`components/General`（Icon/IconPack）