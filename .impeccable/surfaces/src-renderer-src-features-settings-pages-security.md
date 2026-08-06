---
version: 1
slug: "src-renderer-src-features-settings-pages-security"
primary_target: "src/renderer/src/features/settings/pages/Security"
related_targets: []
---

# Security 页面（外部访问安全）产品记录

> surface 级记录：仅覆盖设置应用「应用」分类下的 Security 页面，与根 PRODUCT.md（Tiptap Composer）互不干扰。
> 用户已确认：目标用户为设备所有者本人；本次任务为**全面重新设计**（保留功能与数据流，替换视觉世界）。

## 用户

- 核心用户：Yuna 设备所有者本人，为自己的设备开启外部局域网访问后，需要保护远程连接安全
- 使用场景：在设置应用中进入「应用 → 外部访问安全」，管理 TOTP 二次验证绑定（新增、查看、删除、测试）
- 使用频率：低频、偶发（绑定创建后基本静默运行），但每次操作都要求清晰、可信、无歧义

## 产品目的

管理外部局域网访问的 TOTP 二次验证绑定，为远程连接提供安全保护。成功标准：用户能快速理解每个绑定的状态（已启用/待确认），能在三步内完成绑定创建，能放心地删除不再使用的绑定。

## 定位

这是**凭证管理页而非开关设置页**——页面上没有任何 Switch。用户任务 = 绑定凭证的 CRUD：创建（三步向导：标签 → 二维码 → 验证码）、查看（列表 + 状态）、删除（确认后移除）、验证工具（测试 6 位动态码）。设计必须围绕凭证生命周期组织，而非"开关列表"的惯例。

## 运行上下文

- 位于设置应用「应用」分类下（menuKey `SECURITY`，TileApp 磁贴「外部访问安全」），Win11 风格设置窗口（左侧分类导航 + 右侧内容区）
- 与「乐享AI」「aiKK 人格配置」等应用级设置页并列，是其中唯一的运维管理类页面
- 数据全部经 nodeServer Express 端点（`/auth/totp/binds`、`/auth/totp/bind`、`/auth/totp/bind/verify`、`/auth/totp/bind/delete`、`/auth/totp/validate`），主进程 `totpManager.ts` 存储，渲染侧经 `apis/totp` → `useRequest`
- 绑定存在 `pending`（已生成二维码未确认）与 `active`（已验证激活）两种生命周期状态
- 二维码由服务端生成 dataURL，必须保留可扫码性（对比度、尺寸）

## 能力与约束

- 能力：新增绑定（三步向导）、绑定列表（状态标签、删除确认）、验证工具（测试动态码）、摘要统计（已启用/待确认计数）
- 技术约束：styled-components + `ThemeColor`/`FontSize`/`FontWeight` token；无 any；无内联样式；渲染进程经 nodeServer 通信；Modal 需设置 `getContainer` 挂载到当前窗口容器
- 已知待改进点：`TotpVerifyModal` 未设 `getContainer`；删除按钮无 loading 态；向导第 3 步「验证激活」无实际内容
- 后端契约：`TotpBind = { id, label, secret, status: 'pending' | 'active', createdAt }`，列表响应中 secret 脱敏为 `***`

## 品牌承诺

- 属于 Yuna 设置体系，需与 Win11 风格设置窗口及玻璃拟态卡片体系（GlassBackground/GlassBorder）视觉协调
- 与外部 TOTP 登录页（`TotpBackground` 深色氛围系列：`#0d1226` 底色、蓝色辉光、`TotpPrimary #4f8cff`）同属一个安全验证品牌，色系语言应呼应
- 功能完整保留：创建/列表/删除/验证四条路径缺一不可

## 现有证据

- 现有实现（`pages/Security/` 全套 glass 卡片 + 三步向导）——作为**旧视觉证据**，用户已选择全面重新设计，不做精炼保留
- `styles/Color.ts` 已定义 `TotpBackground` 等 TOTP 深色系列 token——可作新视觉方向的素材
- 设置体系现有布局：左侧 300px 分类导航 + 右侧内容区，页面容器 `width: min(96%, 1000px)`

## 产品原则

1. **信任第一**：安全凭证管理界面必须让状态一目了然（active/pending 清晰区分），任何操作都有明确反馈
2. **凭证生命周期**：设计围绕 create → verify → manage → delete 组织，而非开关列表惯例
3. **低频率高信任**：低频操作不意味着低质量——每一次绑定/删除都应是令人安心的仪式感交互
4. **主题一致**：跟随 ThemeColor CSS 变量体系，浅色/深色自适应，不破坏设置窗口整体语言

## 无障碍与包容

- 二维码可扫码性必须保留（对比度、尺寸 ≥ 可识别）
- 表单控件需有标签，键盘可达（向导步骤、确认弹窗均需 Tab/Enter 可达）
- 状态不能只靠颜色区分（active/pending 需文字 + 图标/点双重标识）
- 颜色对比度符合 WCAG AA

## 未决决策（留给 new-work 方向筛选）

- 新视觉世界的具体方向（概念筛选流程产出，尚未选择）
- 是否强化「安全仪式感」交互（如绑定成功动效、二维码区域氛围）待方向确认后决定


## 已选定视觉方向（new-work 决策）

> 决策时间：2026-08-06 · 骰子分配（seed 62538f2d，ASSIGNED INDEX 5）+ 用户确认
> 全面重新设计（保留功能与数据流，替换视觉世界）

### 方向：密级档案系统（Classified Dossier）

- THESIS：绑定凭证 = 一份涉密档案。创建=签发新档案、待确认=待签发、已启用=获批盖章、删除=碎纸销毁。拒绝「开关列表+玻璃卡片」常规，用安全分级权威感承载信任。
- OWN-WORLD：牛皮纸档案袋底 + 金属档案柜纹理 + 红色密级印章；已启用=绿色「已批准」章、待确认=橙色「待签发」章；等宽字体涉密编号（TOTP-001）；油墨黑正文。
- STORY：用户打开见「档案柜」，密级印章直接显示状态；新增=填写档案标签→打印二维码贴纸→输入动态码完成签发盖章；删除=二次确认后碎纸销毁。
- FIRST VIEWPORT：档案柜标题头 + 已签发/待签发统计栏 + 编号档案卡片列表（编号/标签/印章/日期/验证/销毁操作）。
- 签名交互：删除碎纸动画、签发成功盖章落印、状态印章颜色切换。
- 风险：密级隐喻需克制执行（印章/编号/材质层面，不做谍战cosplay）；档案纸暖白底与 TOTP 登录页深色氛围（#0d1226）的呼应需权衡；pending/active 印章区分需双主题验证。

## 实现记录（2026-08-06 构建完成）

- 改动文件：`pages/Security/index.tsx`、`styles.ts`、`components/TotpBindList.tsx`、`components/TotpBindPopover.tsx`、`components/TotpVerifyModal.tsx`、`styles/Color.ts`
- Color.ts 新增 token（三处同步：WhiteColor/DarkColor/ThemeColor）：DossierGround/DossierBackground/DossierBorder/DossierHoverBackground/DossierInk/StampRed/StampRedBg/StampApprovedBg/StampPendingBg；ThemeColor 走 `var(--dossier-*)` 由 getAllColorRegister 自动注册（convertString camelCase→kebab）
- 视觉落地：档案编号牌（TOTP-001 等宽 Mono）、矩形旋转印章（已批准绿/待签发橙）、二维码贴纸（纸面 + 微旋转）、签发完成盖章态（CheckCircleFilled + 绿章，1300ms 自动关闭）、摘要计数等宽数字
- 功能保留验证：create/list/delete/validate 四条数据流不变；删除按钮新增 loading（deletingId 状态，修复原缺失）；Popover/Popconfirm 用 getPopupContainer、Modal 用 getContainer 挂载当前窗口容器（修复原缺失）
- 质量验证：`tsc --noEmit` 零错误、`eslint` 零错误、`detect.mjs` 零命中
- 已知说明：antd v6 的 Popover/Popconfirm 不支持 getContainer prop，需用 getPopupContainer（已修复 typecheck 报错）
- 验收修复（Code Reviewer 后处理）：F1 内联样式→SealIcon styled 组件；F2 卸载时清理 closeTimer（useEffect cleanup）；F3 拆分 IssueStepContent 子组件（Popover 137 行合规）；F4 验证码字号用 FontSize.XXXLarge；F7 destroyTooltipOnHide→destroyOnHidden；F8 验证 Modal 改文本 Input 保留前导零（InputNumber 会吞 0 开头验证码）；F9 401 分支改用 useMessage.error 挂载窗口容器；F10 createdAt 单次计算；F11 禁用按钮 Tooltip 用 span 包裹可显示
- 验收结论：APPROVE（功能全部保留，无 P0）
