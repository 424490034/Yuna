# 系统设置安全 TOTP 绑定管理能力规格

## 概述

在系统设置中提供「外部访问安全」页面，用于管理 TOTP 二次验证绑定，支持绑定新增、验证测试和删除操作。

## 功能需求

### FR-1: 外部访问安全设置入口

- 系统设置菜单新增「外部访问安全」配置项（参考乐享AI的 TileApp 结构）
- 点击「外部访问安全」进入 TOTP 绑定管理页面
- 页面使用项目统一的 tile 卡片风格

### FR-2: 绑定列表展示

- 展示所有已创建绑定，包含标签、状态（pending/active）
- 列表支持空状态提示（未绑定任何用户）
- 列表支持刷新

### FR-3: 新增绑定

- 用户输入绑定标签（如"张三"、"手机"）
- 后端生成 Secret 和二维码，二维码通过 Popover 展示（不占用页面位置）
- 用户输入 6 位验证码确认绑定，确认后才激活为 active 状态
- 绑定成功后刷新列表

### FR-4: 验证绑定

- 对已绑定的用户，可输入验证码验证工具是否正常
- 验证成功给予明确反馈

### FR-5: 删除绑定

- 对已绑定用户可执行删除操作
- 删除前需确认（防误操作）
- 删除成功后刷新列表

### FR-6: 操作按钮风格

- 所有操作按钮采用 icon 方式（无文字）
- 使用项目 IconPack 组件
- 操作期间按钮显示 loading 状态

## 非功能需求

- 复用 `apis/totp` 已实现的 useRequest 封装
- 样式强制使用 styled-components + Color.ts / FontSize.ts / FontWeight.ts
- 组件遵循单一职责，模块化拆分
- 弹窗使用 antd Modal，表单使用 antd Form

## 外部接口

### POST /auth/totp/bind
创建新绑定，返回 `{ bind, uri, qrCode }`（内部接口）。

### POST /auth/totp/bind/verify
验证绑定码，确认后激活绑定（内部接口）。

### GET /auth/totp/binds
获取所有绑定列表（内部接口）。

### POST /auth/totp/bind/delete
删除指定绑定（body 传 bindId，内部接口）。
