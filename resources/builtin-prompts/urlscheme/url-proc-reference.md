---
key: url.proc.reference
title: proc:// 长尾语法参考
category: urlscheme
version: 1
description: proc:// 的管道流、stdin 与 mode 等长尾语法，按需经 help://read/urls 读取
---
proc://<id>/streams 列出后台任务保留的管道流；proc://<id>/streams/<n> 读取第 n 条流的保留字节。流式输出被管道截留期间读 /streams/<n> 即可看到已流出的字节，禁止为看输出重跑原命令。write proc://<service>（content 为 stdin，空 content 为回车）向常驻服务写入输入；write proc://<service>/mode content 为 persist、session 或 detached 切换服务生命周期。stdin 与 mode 仅常驻服务可用；进程内任务与子代理无输入通道。
