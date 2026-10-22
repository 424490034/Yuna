# 二期 P-1 ~ P-7 内核落地证据

> 口径：只记录已落盘、已跑门禁的内容。所有代码位于副线分支，**只提交、未合并、未推送**。
> 关联：[24-完成内容总览](../24-完成内容总览.md)、[21-执行报告](../21-执行报告.md) §13。

---

## 1. 分支与提交

| 分支 | 提交 | 内容 |
|---|---|---|
| `feat/ide-runtime-phase2-security` | `c8652b7b` | P-3 安全与合规 |
| `feat/ide-runtime-phase2-observability` | `cfd3f52a` | P-4 可观测与调试 |
| `feat/ide-runtime-phase2-core` | `2dad8b5e` | P-1 行内协议 + P-5 provider 健壮性 |
| `feat/ide-runtime-phase2-core` | `1408cc30` | P-2 记忆巩固 |
| `feat/ide-runtime-phase2-ecosystem` | `84b83fef` | P-6 生态发现 / 技能包 / 钩子 / 命令注册表 |
| `feat/ide-runtime-phase2-ecosystem` | `c26d1627` | P-6 余项：DAP / SSH 池 / 大文件分片 |
| `feat/ide-runtime-phase2-ecosystem` | `1e5a9c84` | P-7 TTS / STT / 会话导出 |
| `feat/ide-runtime-phase2-ecosystem` | `5c8e239f` | P-7 余项：DOCX / XLSX / PPTX / 片段分享 |

---

## 2. P-6 余项：调试与协作传输内核

| 文件 | 能力 | 关键约束 |
|---|---|---|
| `ide/dap/dapProtocolCore.ts` | `Content-Length` 帧编解码、请求-响应配对、超时、事件分发 | 半帧不误判；按 UTF-8 字节计长；超限帧丢弃；未知报文记录错误不阻断 |
| `ide/dap/dapSessionCore.ts` | 会话阶段机、初始化握手、配置完成、断点登记与 `verified` 回写、线程/调用栈、继续执行、终止 | 终止后拒绝新请求；断点去重排序；能力缺失时跳过配置完成 |
| `ide/ssh/sshPoolCore.ts` | 目标键、并发上限、空闲复用、断链移出、心跳保活、空闲回收、指数退避 | 仅策略层，不建 socket；占用连接不回收；成功后重置失败计数 |
| `ide/transfer/blobChunkCore.ts` | 分片规划、按大小分档、并发窗口、失败重排、断点续传、摘要校验 | 覆盖完整不重叠；空文件零分片；非法总量抛错；摘要长度与字符集校验 |

用例：`ide/__tests__/ecosystemRemainder.test.ts`（31 例，全绿）。

---

## 3. P-7 余项：文档生成与片段分享

### 3.1 模块

| 文件 | 能力 |
|---|---|
| `ide/docs/zipStoreCore.ts` | 零依赖 ZIP 打包（store）：CRC32、UTF-8 标记、固定时间戳、重复/越界路径拒绝 |
| `ide/docs/ooxmlXmlCore.ts` | XML 转义与非法控制字符剔除 |
| `ide/docs/docxPartsCore.ts` + `docxBuildCore.ts` | 标题 / 段落 / 项目符号 / 有序列表 / 代码块 / 表格；样式、编号、属性与页面设置齐全 |
| `ide/docs/xlsxPartsCore.ts` + `xlsxBuildCore.ts` | 多工作表、内联字符串 / 数字 / 布尔、表头加粗、冻结首行、列宽、表名清洗去重 |
| `ide/docs/pptxPartsCore.ts` + `pptxBuildCore.ts` | 每页标题 + 要点文本框；母版、版式、主题、页关系齐全 |
| `ide/docs/sessionClipCore.ts` | 片段装配（角色分段）、脱敏注入、超长截断标记、有效期、消费/撤销/清理 |

### 3.2 外部校验（Python 3.11）

生成样例（`YUAN_DOCS_ARTIFACT_DIR` 落盘）后执行：

```
sample.docx: entries=8  xml=8  missing_rels=[]
sample.xlsx: entries=8  xml=8  missing_rels=[]
sample.pptx: entries=15 xml=15 missing_rels=[]
xlsx sheets: ['汇总'] → 3 行 × 2 列，A2=运行时，B2=50，冻结窗格 A2
```

校验内容：`zipfile.testzip()` 无损坏条目；全部 `.xml` / `.rels` 可被 ElementTree 解析；所有关系目标在包内存在；xlsx 可被 openpyxl 正常加载。

### 3.3 用例

| 套件 | 用例 |
|---|---|
| `mediaCore.test.ts`（TTS / STT / 会话导出） | 14 |
| `docsPackageCore.test.ts`（ZIP / DOCX / XLSX / PPTX） | 18 |
| `clipShareCore.test.ts`（片段载荷与本地库） | 8 |

---

## 4. 门禁结果

| 分支 | typecheck | lint:changed | rules:check | jest |
|---|---|---|---|---|
| `phase2-ecosystem`（P-6 余项 + P-7 余项） | 通过 | 通过 | 通过 | 31 + 26 全绿 |

> 首次实现中修正：`Buffer<ArrayBufferLike>` 泛型不匹配（显式标注 `Buffer`）；控制字符正则触发 `no-control-regex`（改为按码点过滤）；断点用例期望值与假适配器不一致；空闲回收用例误用同一连接（先占后用）。

---

## 5. 未完成部分

| 项 | 原因 |
|---|---|
| DAP 与真实调试器联调 | 需具体适配器与断点链路实测 |
| SSH 池接入真实连接 | 传输层（ssh2 等）未引入，池只提供策略 |
| 大文件片真实上传 | 需宿主上传通道与鉴权 |
| 文档生成接入 UI / RPC | 内核已可产出字节，尚未挂到会话导出入口 |
| 片段分享真实分发 | 需上传通道与访问控制 |
| Office / WPS 打开验证 | 本机无 Office / LibreOffice，已完成结构与 XML 校验 |
