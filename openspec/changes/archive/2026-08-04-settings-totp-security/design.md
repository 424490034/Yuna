# 系统设置 → 安全 TOTP 绑定管理 — 架构设计

<!--
archived-with: 2026-08-04-settings-totp-security
status: archived
-->

## 整体架构

```
系统设置页面 (features/settings)
  └── SettingMenuComp 渲染菜单项
        └── 「外部访问安全」配置项 (Apps.ts, TileApp + Security menuKey)
              └── SettingsPagesComp 映射到 Security 页面
                    └── Security/index.tsx (页面入口)
                          ├── TotpBindList        — 已绑定用户列表
                          ├── TotpBindPopover     — 新增绑定（二维码 Popover 展示）
                          ├── TotpVerifyModal     — 验证绑定（测试工具）
                          └── 删除确认 (Popconfirm)
```

## 配置注册链路

### 1. `SettingsMenuKeys.ts` 新增枚举

```typescript
// info 系统设置 => 安全 => TOTP 绑定管理
Security = 'SECURITY',
```

### 2. `Apps.ts` 新增「外部访问安全」配置项（参考乐享AI结构）

```typescript
{
  type: SettingMenuType.TileApp,
  name: '外部访问安全',
  desc: '外部局域网访问的 TOTP 二次验证管理',
  icon: 'security',  // 或使用 IconPack 组件
  menuKey: SettingsMenuKeys.Security,
  childMenu: [
    {
      type: SettingMenuType.CustomComp,
      menuKey: SettingsMenuKeys.Security,
      childMenu: [],
    },
  ],
},
```

### 3. `pages/index.tsx` 注册

```typescript
[SettingsMenuKeys.Security]: <SecurityPage />,
```

## 页面模块设计

### Security/index.tsx — 页面入口

- 使用 `useTotpBinds` 拉取绑定列表
- 使用 `useMessage` 反馈操作结果
- 渲染「新增绑定」按钮（icon）+ 绑定列表

### TotpBindList — 绑定列表

| 字段 | 说明 |
|------|------|
| 绑定标签 | 用户设置的名称 |
| 状态 | `pending`（待确认）/ `active`（已启用） |
| 操作 | 验证（icon）、删除（icon） |

UI 参考 `BuiltinShortcutInlineCard.tsx` 的 tile 卡片布局：
- `className="tile"` 卡片行
- `settingsIcon` 图标 + 名称/描述
- 右侧操作区 icon 按钮

### TotpBindPopover — 新增绑定

流程（二维码 Popover 展示，不占用页面位置）：
1. 点击「新增绑定」icon 按钮打开 Popover
2. 输入绑定标签（如"张三"、"手机"）
3. 调用 `useTotpCreateBind` → 返回 `{ bind, uri, qrCode }`
4. 在 Popover 内展示二维码（qrcode DataURL）
5. 输入 6 位验证码 → 调用 `useTotpVerifyBind` 确认激活
6. 成功 → 刷新列表 + 关闭 Popover

### TotpVerifyModal — 验证绑定

流程：
1. 选择目标绑定（列表传入）
2. 输入 6 位验证码
3. 调用后端验证（复用 totp validate 逻辑验证工具正常）
4. 成功 → 提示"验证成功"

## 状态管理

- 使用 `useTotpBinds`（自动加载）+ `refetch` 手动刷新
- 各弹窗内部维护自身状态（useState + useCallback）
- 操作 loading 状态跟随 useRequest 的 loading

## UI 风格约束（参考 BuiltinShortcutInlineCard）

- `className="tile"` 卡片行 + `tile_desc` 描述
- `settingsIcon` 图标（IconPack 组件，size=20）
- 操作按钮使用 antd Button + IconPack（icon 方式，无文字）
- 颜色使用 `Color.ts`，字体使用 `FontSize.ts`/`FontWeight.ts`
- 弹窗使用 antd Modal

## API 依赖（已实现）

| Hook | 端点 | 用途 |
|------|------|------|
| `useTotpCreateBind` | POST `/auth/totp/bind` | 创建绑定（Popover 内展示二维码） |
| `useTotpVerifyBind` | POST `/auth/totp/bind/verify` | 确认激活 |
| `useTotpBinds` | GET `/auth/totp/binds` | 列表 |
| `useTotpDeleteBind` | POST `/auth/totp/bind/delete` | 删除 |
| `useTotpValidate` | POST `/auth/totp/validate` | 验证工具 |
| `useTotpStatus` | GET `/auth/totp/status` | 状态 |
