---
key: url.proc
title: proc:// 文档面
category: urlscheme
version: 3
description: 后台任务/运行中子代理/常驻服务统一控制面（proc://）的 system 段用法说明
---
proc:// — 后台任务、运行中子代理与常驻服务列表；proc://<id> — 单目标状态（任务给结果/错误，子代理给活动与 agent:// 转录指针，服务附日志尾部与日志文件定位）。
proc://<id>/streams 列出后台任务保留的管道流；proc://<id>/streams/<n> 读取第 n 条流的保留字节（仅挂载了流记录器的任务可读）。
流式输出被 `| tail`/`| grep` 等管道截留期间，读 /streams/<n> 即可看到已流出的字节；禁止为看到输出而重跑原命令。
write proc://<id>/kill 终止任务/子代理/服务（无需内容，可省略 content）；write proc://<service>（content 为其 stdin，空 content 为回车）向常驻服务写入输入；write proc://<service>/mode content 为 persist、session 或 detached 切换服务生命周期。
stdin 与 mode 仅常驻服务可用；进程内任务与子代理无输入通道，写入会被拒绝并引导用 kill。读取 /kill、/mode 不产生任何效果（只可写入）。
