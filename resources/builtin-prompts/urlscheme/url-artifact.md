---
key: url.artifact
title: artifact:// 文档面
category: urlscheme
version: 2
description: 命令输出溢出产物读取协议（artifact://）的 system 段用法说明
---
artifact://<数字编号> — 读取命令输出溢出落盘的原始产物文本（编号见工具结果中的溢出提示）。
大文件用行选择器分页：artifact://<id>:1-3000 或 artifact://<id>:raw:1-3000（raw 保留原始行）。
产物目录为当前工作区 .yuna/shell-output。
