# Telegram Bot Token 获取指引

> 适用场景：yuna 设置 → 执行与安全 → 机器人 → 新建 Telegram 机器人。

## 一、创建机器人

1. 在 Telegram 中搜索并打开官方账号 `@BotFather`
2. 发送 `/newbot`
3. 按提示输入机器人显示名（任意）
4. 按提示输入机器人用户名（必须以 `bot` 结尾，例如 `my_yuna_helper_bot`）
5. 创建成功后 BotFather 返回一串 Token

## 二、Token 形态

Token 形如 `123456789:AAxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`（冒号前为 bot id，后为密钥）。

- 该 Token 等同机器人密码，不要泄露、不要提交到代码仓库
- 泄露后可在 BotFather 中使用 `/revoke` 重置

## 三、填入 yuna

1. 设置 → 执行与安全 → 机器人 → 新建机器人，平台选择 Telegram
2. 将 Token 粘贴到「Bot Token」字段
3. 按需填写私聊白名单（allowedReplyUserIds）与代理地址（proxyUrl，国内网络通常需要）
4. 保存并启用，面板徽标变为 running 即接入成功

## 四、获取自己的 Chat ID

1. 在 Telegram 中私聊你的机器人，发送任意一条消息
2. 在机器人对话中发送 `/whoami`
3. 机器人会回复当前渠道、账号、聊天 ID 与线程 ID
4. 将聊天 ID 填入白名单即可正常对话

## 五、验证

- 手机 Telegram 给机器人发文本 → yuna 渠道线程出现消息 → 机器人回复 → 手机收到回复
- 详细步骤见 `docs/渠道测试/渠道真实闭环测试清单.md`
