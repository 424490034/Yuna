# Tasks: feat-ide-desktop-pet-enhancement

> 构建阶段按依赖关系分 wave 派发。TDD 模式在 build 阶段确认。
> 设计基线：design.md（2026-11-27 全对齐参考项目 26 项）。

## Wave 1 · 基础设施（无依赖）

- [x] T1 配置层扩展：petSettingsStore 增加多实例 pets[]（id/name/size/position/display/四开关 balanceEnabled+whisperEnabled+workStatusEnabled+fixedEnabled/实例级 whisperPrompt）、physics{gravity:1400,restitution:0.78,groundFriction:2.5,ceilingBounce:true,throwPower:1.0,petCollision:true,dragSpring:true}、font、whisperModel/chatModel 双模型、chatMemoryRounds:10、配图三开关+chatImageLimit、chatAnimationEnabled、notificationsEnabled+notifyWhenFocused、eventsRefreshSec{balance:1800,whisper:300,sleepTalk:60}、environmentCity、三层人设合并逻辑；首只默认实例生成（size=260 右上角，不迁移旧字段）；单测（主进程 TDD）
- [x] T2 动画配置化：animations 结构对齐参考（idle/turn/drag/clicks/moves{default{minDist:60,maxDist:240,margin:20,leadSec:2,tailSec:2}+actions}/categories 含 noMirror/events{balance 6 档 index 公式、whisper 3 段、workStatus 6 档}/sleep 套数组/baifan）+ animationWeights{idle:10,turn:5,move:5}（fixedEnabled 时 turn/move 按 0）+ 用户配置整段覆盖合并；迁移 whale/orb 为内置 pack（渲染层）
- [x] T3 pet pack 扫描：内置 assets + `<userData>/pet/<名>-config.json` + `<名>-animation/*.webm` 双轨，nodeServer 静态素材路由 `/pet-asset/<root>/<file>`；非法配置显式报错并跳过；单测（主进程 TDD）

## Wave 2 · 窗口与物理（依赖 T1）

- [x] T4 窗口策略改造：win.ts 覆盖工作区 + 多实例命中矩形并集穿透（petMouseGuard 扩展+节流）；新增 pet:state-report 500ms 状态快照上报通道（主进程+渲染层）
- [x] T5 物理引擎（对齐参考七模块）：physics/{constants,throw,release,spring,squash,collide,contact} 纯函数 + 每实例 rAF 驱动器——半隐式欧拉 dt≤0.05s、AABB 边界 resolveContact（墙地共用 restitution/ceilingBounce/groundFriction）、过阻尼弹簧跟手（K=200/C=30，dragSpring 可切刚性）、甩抛公式（200ms 轨迹/150ms 端点均速×0.5+峰值×0.5+末段增益≤60%/软上限 3600×throwPower/<500px/s 温柔放下）、挤压（落地速度 300-1500 映射深度/220ms 曲线/easeOutBack 过冲 1.12/prefers-reduced-motion）、AABB 互撞动量守恒 e=0.995 质量∝size²、子步防穿透（8px/64）；jest 数值单测（渲染层 TDD）
- [ ] T6 交互接线：拖拽选中实例→弹簧跟手→松开甩抛；双击弹弓；触屏 pointer 同链路；vx 朝向翻转；多实例互撞注册槽位；悬停快捷键 T/D/S

## Wave 3 · 多开渲染（依赖 T2/T4/T5）

- [ ] T7 多实例渲染：PetInstance（动画双缓冲/朝向 scaleX/挤压 scaleY 叠加/FIFO 气泡队列/睡觉多套睡姿随机+梦话 sleepTalk:60s+被打扰拒绝台词三层文案）+ PetStage 编排 + 各实例独立 size/position/display/开关
- [ ] T8 右键菜单扩展：天气/余额/待办/睡觉多套/宠物管理/回到原位 + 第三方菜单项「更多」收纳（owner 覆盖/重名子菜单）+ 点击音效 loading 规范

## Wave 4 · 灵魂（依赖 T1/T7）

- [ ] T9 宠物对话：usePetChat 复用 /ide/chat/rpc + setHeadlessTurnPolicy；双模型（whisperModel/chatModel 空跟随当前对话+失败回落重试）；三层人设；记忆 chatMemoryRounds 轮裁剪+轮次成对删除+残留清理+对话窗画线标记；发图 4 入口（选文件/截图/拖拽/Ctrl+V）存 attachment sha256 引用；回答配 memes 表情包（chatImageEnabled/chatImageLimit:20）；[动作:名称] 解析联动 anim 点播；LLM 失败回落静态池
- [ ] T10 碎碎念升级：周期 whisper:300s（LLM 优先静态兜底）+ events.whisper 3 段演出动画；对话回复与手动碎碎念接 voiceAnnounce 念出（周期自动默认不念）
- [ ] T11 对话窗 UI：历史消息/输入框/话筒（复用 ASR）/图片预览/删除轮次（画线标记）/清空（含已删宠物残留）

## Wave 5 · 周边（依赖 T1，可并行）

- [ ] T12 天气与位置：environmentCity 覆盖 + IP 粗定位 + Open-Meteo + 30 分钟缓存（?fresh=1 强刷）；右键查询气泡（气温/体感/湿度/风速/图标）；注入对话背景行（含「不一定准」「这次没查到」措辞）
- [ ] T13 余额分档：本地用量（petUsageCost）+ 外部服务商登记拉取（未登记/失败弹说明气泡）；六档 index=p===100?5:floor(p/20) 映射 events.balance 动画+气泡
- [ ] T14 待办事项：todos.json 落盘 + CRUD 接口（排序未完成在前/到期近靠前/无期限垫底）+ 头顶面板（两行滚动/删除两次确认/过期拦截/D 键/拖宠物不收起）+ 主进程梯度提醒（24h→12h→4h→1h→20m→5m/逾期 30min·6h/端离线等连上再补/宠物念出可关）
- [ ] T15 系统通知：Electron Notification + 点击 focus-session 回会话；桥接 workEnd/waiting-input；notifyWhenFocused 前台免打扰
- [ ] T16 桌宠托盘：复用 tray 基建（显示/隐藏/睡觉/回到原位/退出）

## Wave 6 · 对外接口（依赖 T7/T9）

- [ ] T17 petApi 路由组全量：state（叶子化 sections+pets每叶{counter,data}/长轮询 since+timeout≤10s 成对必填/首拉基线）、whisper、broadcast（需锁）、bubble/clear（需锁）、chat POST/GET/DELETE+chat/memory、anim（需锁→playbackId）+playback/{id}（wait 挂起查 currentTime/duration/paused/buffering）、position（归一化+direct/spring/line）、throw、sleep/wake（锁期间拒绝睡下）、focus-session、work-status 外部槽、balance 手动刷新、environment、todos、menu/item+menu/events（owner 覆盖/读取即消费）、lock/lock-release（取锁叫醒/锁期间全事件让路/用户抢锁）、reload；渲染层事件桥执行
- [ ] T18 usePetApi 渲染层 hook（IDE 其他 feature 等价驱动：say/anim/sleep/读状态）
- [ ] T19 api-tester 调试页 tools/pet-api-tester.html（state/whisper/broadcast/anim/sleep/todos/lock 直观试用）

## Wave 7 · 设置页与收尾（依赖前述）

- [ ] T20 设置页扩展：物理参数（physics 七字段）/宠物管理（多开增删+每只 size/position/display/四开关/pack 列表分组）/宠物 AI（双模型下拉/三层人设/记忆轮数/配图三开关+上限/动作联动）/待办/通知（notifyWhenFocused）/碎碎念周期/梦话周期/font，即改即存，--void-* 令牌
- [ ] T21 动画资产扩容：并入 dsh-pet MIT webm 素材（100+，含 balance/whisper/workStatus/events 演出与 memes 表情包图）到内置 pack，命名空间隔离，冷加载只载 idle 池
- [ ] T22 明暗双主题实机核对 + 全功能验收（多开/物理手感/互撞/对话+配图+动作联动/天气/余额/待办/通知/托盘/对外 API 全接口+api-tester/快捷键），jest 全量 + typecheck + eslint 指定文件

## 验收标准（DoD 摘要）

1. 多只宠物同屏各自独立（size/position/display/四开关），AABB 互撞动量守恒弹开，甩抛/弹弓/弹簧跟手/挤压手感与参数默认值同参考项目。
2. pet pack 目录即放即发现，素材与动画池按 root 严格隔离，非法配置显式报错跳过。
3. 宠物可对话：双模型+三层人设+记忆轮裁剪+轮次删除+配图（发图进记忆/回答配 memes）+[动作:名称] 联动；碎碎念 300s 周期 LLM 优先，whisper 演出动画，回复可念出。
4. 天气（含 environmentCity 覆盖与措辞）/余额六档/待办（排序+梯度提醒+二次确认）/系统通知（notifyWhenFocused）/托盘全部可用，快捷键 T/D/S。
5. petApi 全接口可用且语义对齐（叶子化 state 长轮询/whisper-broadcast 拆分/playback 回执/position 三模式/第三方菜单项/占用锁全事件让路），api-tester 页可演示第三方驱动。
6. jest 单测通过（物理数值/扫描器/API 语义/对话装配），typecheck/eslint 通过，明暗双主题实机核对无反模式。
