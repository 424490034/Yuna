---
key: url.security
title: security:// 文档面
category: urlscheme
version: 3
description: 安全扫描结果只读协议（security://）的 system 段用法说明
---
security://scans — 只读安全扫描结果：扫描列表；security://scans/<id> 单次扫描概要。
security://scans/<id>/findings 发现列表，findings/<fid> 单条发现（ID/规则/严重级/位置/证据/修复建议；产物未记录证据或修复建议时标注「本扫描产物未记录…」）；manifest/coverage/provenance/sarif 为机器可读导出。
数据源为持久扫描库（提交预检登记）与本地扫描产物；写操作请使用对应的安全工具。
