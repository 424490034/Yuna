---
key: url.agent
title: agent:// 文档面
category: urlscheme
version: 3
description: 子代理输出读取与消息投递协议（agent://）的 system 段用法说明
---
agent:// — 子代理任务索引；agent://<taskId> — 读取该子代理最新完成的输出（未发布时返回状态与运行进度视图）。
agent://<taskId>/<json-path> — 按路径提取结果 JSON 字段：以 `/` 逐段走查（如 agent://P.C/reports/0/data，数组用数字索引），并兼容点分段（如 items.0.name）；字符串字段按散文原样返回。
任务 id 支持嵌套点分 id（子代理再派生的任务）；id 内的点属于 id 本身，路径分段以 URL 中的 `/` 为准。
write agent://<taskId> — 向该子代理投递消息（写入即消息投递，不是文件写入）；附 `?progress` 表示随后还有正式回复的进度更新（单目标有效）。
write agent://all — 仅主代理可向可见对等子代理广播消息（子代理请改用 agent://<id> 显式指定目标）；agent://all 只写不读，读取会给出广播写入引导。

被新轮取代或已停止的任务先给状态横幅再给历史输出；运行中任务读取返回进度视图，完整转录见 history://<taskId>。
agent://peers — 列出可见对等实例；agent://<pid> — 按实例/进程 id 跨实例读取。
