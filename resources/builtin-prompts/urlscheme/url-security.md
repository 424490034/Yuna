---
key: url.security
title: security:// 文档面
category: urlscheme
version: 4
description: 安全扫描结果只读协议（security://）的 system 段用法说明
---
security://scans — 只读安全扫描结果：扫描列表（含 status 生命周期列：planned/running/completed/partial/cancelled/failed）；security://scans/<id> 单次扫描概要。
security://scans/<id>/findings 发现列表，findings/<fid> 单条发现（ID/规则/严重级/位置/证据/修复建议；产物未记录证据或修复建议时标注「本扫描产物未记录…」）；manifest/coverage/provenance/report/sarif 为机器可读导出。
report 优先返回扫描器产出的持久化报告，缺失时按发现清单实时合成；provenance 导出前强制剥除账号/组织/邮箱/token 等私有字段；超限资源截断并附 notes 提示。
数据源为按项目隔离的持久扫描库（提交预检登记）与本地扫描产物；写操作请使用对应的安全工具。
