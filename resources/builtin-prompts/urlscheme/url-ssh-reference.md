---
key: url.ssh.reference
title: ssh:// 长尾语法参考
category: urlscheme
version: 1
description: ssh:// 的 HOME 展开、百分号编码与读取上限，按需经 help://read/urls 读取
---
ssh://host/<path>：profile 为终端配置的 SSH 连接名（名称含特殊字符时用百分号编码），仅按名寻址已配置目标，不接受 user@/端口覆盖。路径中字面出现 : ? # 时须编码为 %3A %3F %23（:N-M 行选择器与 authority 尾部端口除外）。路径 /~ 与 /~/... 展开为该连接账号的远端 HOME，/~user 不支持。远端须以 POSIX 语义寻址；读取仅接受 UTF-8 文本且单文件 ≤1 MiB，超限/二进制/特殊文件显式拒绝。
