# 任务清单

## 配置注册

- [x] 新增 `SettingsMenuKeys.Security` 枚举值
- [x] `Apps.ts` 新增「外部访问安全」配置项（TileApp + menuKey + childMenu）
- [x] `pages/index.tsx` 注册 `SecurityPage` 组件

## 页面组件

- [x] 创建 `pages/Security/index.tsx` — 外部访问安全设置页面入口
  - 使用 `useTotpBinds` 获取绑定列表
  - 渲染绑定列表 + 新增绑定 Popover 触发按钮
- [x] 创建 `pages/Security/components/TotpBindList.tsx` — 绑定列表组件
  - 展示绑定标签、状态、操作按钮（验证/删除）
  - 参考 BuiltinShortcutInlineCard 的 tile 卡片风格
- [x] 创建 `pages/Security/components/TotpBindPopover.tsx` — 新增绑定 Popover
  - 输入标签 → Popover 内展示二维码 → 输入验证码确认
- [x] 创建 `pages/Security/components/TotpVerifyModal.tsx` — 验证弹窗
  - 输入验证码，验证工具是否正常
- [x] 创建 `pages/Security/styles.ts` — 样式定义

## 验证

- [x] TypeScript 类型检查通过（EXIT 0）
- [x] ESLint 检查通过（EXIT 0）