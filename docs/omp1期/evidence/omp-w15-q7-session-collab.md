# 六期收口 B · Q7 会话包 / 外部导入 / 协作验收证据

> 执行分支：`port/omp-w15-b`
> 基线提交：`93b86183f`
> 执行日期：2026-11-18
> 范围：会话包跨目录解包、外部会话只读导入、协作双端 resync、无残留连接

## 1. 审计结论

Q1~Q6 已合并实现复核通过，本次只补验收，不改业务逻辑：

| 能力 | 既有落点 | 审计结论 |
|---|---|---|
| 会话包 tar | `sessionPackArchiveCore`、`sessionPackArchiveService` | 先列成员与校验路径，再解包；manifest/会话头/blob sha256 全校验 |
| 跨目录解包 | `unpackSessionArchiveFile` | 会话头按目标线程 id 与工作区键重写，附件与 blob 落到目标会话根 |
| 外部只读导入 | `foreignSessionImportService`、`foreignSessionDiscoveryService` | 外部目录只读，来源路径限定在配置根内，本地写入新身份与面包屑 |
| 导入接线 | `sessionPackRpc` 的 `foreign-list` / `foreign-import` | 与归档导出/导入共用同一 RPC 入口 |
| 协作协议 | `CollabRegistry`、`collabSyncCore` | 快照分块、增量投递、队列溢出标记 resync、换房与结束清理 |
| 鉴权与清理 | `connectionCore`、`stopShare`、`sweep` | 结束共享吊销房间连接并停止会话订阅 |

## 2. 验收用例

| 落点 | 说明 |
|---|---|
| `src/main/utils/aiRuntime/ide/session/__tests__/q7SessionTransferAcceptance.test.ts` | 经会话包 RPC 从 A 会话根导出并解包到 B 会话根；外部会话列表/导入端到端 |
| `src/main/utils/aiRuntime/ide/session/__tests__/q7CollabAcceptance.test.ts` | host/guest 双端 resync、条目一致、停止共享后连接与订阅清零 |

## 3. 场景验收

| 场景 | 验收内容 | 结果 |
|---|---|---|
| 跨目录解包 | A 会话根导出 tar，B 会话根导入新线程；头部 threadId/workspaceKey 改写 | 通过 |
| 附件与 blob | 转录附件按新线程目录还原；blob 内容寻址在目标存储可读 | 通过 |
| 只读导入 | 导入前后来源文件内容与目录列表不变 | 通过 |
| 新身份落盘 | 本地线程 id 与来源 id 不同，头部工作区键为本地工作区 | 通过 |
| 面包屑 | 导入条目末尾写自定义面包屑，来源标识可回溯 | 通过 |
| 双端 resync | 会话条目减少触发 resync，guest 重新收快照后与 host 条目数一致 | 通过 |
| 无残留连接 | 停止共享后 host/guest 令牌失效，房间成员判定为 false，会话订阅数为 0 | 通过 |

## 4. 验证命令与结果

```bash
pnpm exec jest \
  src/main/utils/aiRuntime/ide/session/__tests__/q7SessionTransferAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/session/__tests__/q7CollabAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/session/__tests__/sessionPackRpc.test.ts \
  src/main/utils/aiRuntime/ide/session/__tests__/sessionPackArchiveCore.test.ts \
  src/main/utils/aiRuntime/ide/session/__tests__/foreignSessionImportService.test.ts \
  src/main/utils/aiRuntime/ide/collab \
  --runInBand --forceExit
```

结果：18 套 / 82 用例通过。

```bash
pnpm exec eslint <本次改动文件>
pnpm run typecheck
pnpm run rules:check
```

结果：ESLint 无告警；类型检查通过；规范校验通过。

## 5. 残余说明

- 本轮验收在服务与 RPC 层完成，未启动真实 Electron 窗口做人工导入/协作操作。
- 协作 relay 路径由既有 relay 用例覆盖，本轮补充的是本地 host/guest 双端 resync 与连接清理。
