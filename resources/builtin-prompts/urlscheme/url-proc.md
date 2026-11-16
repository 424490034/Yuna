---
key: url.proc
title: proc:// 文档面
category: urlscheme
version: 3
description: 后台任务/运行中子代理/常驻服务统一控制面（proc://）的 system 段用法说明
---
proc:// — 后台任务、运行中子代理与常驻服务列表；proc://<id> — 单目标状态（任务给结果/错误，子代理给活动与 agent:// 转录指针，服务附日志尾部与日志文件定位）。
write proc://<id>/kill 终止任务/子代理/服务（无需内容，可省略 content）；被取代或缺失的任务用 agent://<id>、history://<id> 追踪。
