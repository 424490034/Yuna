# NapCat 环境搭建指引

> 适用场景：yuna 设置 → 执行与安全 → 机器人 → QQ 卡 → 进阶功能（OneBot 桥接）。
> NapCat 是 QQ 协议端实现，遵循 OneBot v11 规范；yuna 侧作为反向 WebSocket 服务端接收事件。

## 一、风险提示（务必先读）

- OneBot 桥接使用第三方协议实现，与《QQ 软件许可协议》相悖，账号存在限制登录、冻结、封禁风险，同设备/IP 的其他账号可能被波及。
- **务必使用 QQ 小号测试**，不要使用主账号。
- 启用前需在 yuna 面板中阅读并确认风险提示（确认一次后不再重复弹出）。

## 二、下载与解压

1. 打开 NapCat 发布页：`https://github.com/NapNeko/NapCatQQ/releases`
2. 下载 Windows 版本（NapCat.Shell 或 NapCat.Framework，按发布页说明选择）
3. 解压到**无中文、无空格**的目录（例如 `D:\tools\NapCat`）

## 三、QQ 小号登录

1. 启动 NapCat（按发布页说明运行启动脚本）
2. 按提示扫码或快速登录 **QQ 小号**
3. 登录成功后打开 NapCat WebUI（默认地址以启动日志为准）

## 四、配置反向 WebSocket

在 NapCat WebUI → 网络配置 → **WebSocket 客户端** 中新增配置：

| 配置项 | 值 |
|---|---|
| URL | `ws://127.0.0.1:6700` |
| 启用 | 勾选 |
| Token | 若 yuna 面板配置了 accessToken，则填同一值；未配置则留空 |

> 端口需与 yuna 面板「OneBot 桥接」配置的端口一致（默认 6700）。

## 五、验证

1. NapCat 日志出现 `WebSocket Client connected` 之类的连接成功记录
2. yuna 面板桥接卡显示协议端在线（未连接时显示离线）
3. 用小号私聊机器人账号发送一条文本，观察 IDE 渠道线程是否收到消息

## 六、常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| 连接立即断开（关闭码 4001） | Token 不匹配 | 两侧 accessToken 填同一个值 |
| 连接失败 | 端口被占用 | 修改 yuna 面板端口并同步修改 NapCat 侧 URL |
| 无法连接 | 本机回环被防火墙拦截 | 放行 127.0.0.1 回环或临时关闭安全软件验证 |
| 已连接但无回复 | 白名单为空（fail-closed 全拒） | 在面板填写私聊白名单 allowUsers / 群白名单 allowGroups |
| 群消息无回复 | 群聊默认仅 @ 触发 | 在群里 @ 机器人，或在面板关闭「仅 @ 触发」 |
