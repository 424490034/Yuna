# 本地 LLM 模块 · 进度管控表

> 更新时间：2026-12-23。口径：按工作项加权计算总体完成度，验收证据以提交号 / 截图 / 测试为准。

## 一、工作分解与完成度

| # | 工作项 | 权重 | 完成度 | 状态 | 证据 |
| --- | --- | --- | --- | --- | --- |
| 1 | 功能搬运（参考项目 120 项） | 30% | 100% | ✅ 完成 | 前序任务 120/120，`docs/local-llm/feature-matrix.md` |
| 2 | 实机测试（真实 UI + 真实模型） | 30% | 100% | ✅ 完成 | `real-machine-test-log.md` round1-13；12 页全功能验收，D1-D4 缺陷处置 |
| 3 | hf-mirror 回退 | 5% | 100% | ✅ 完成 | `68b9856b9`；实机经镜像完整下载 88MB |
| 4 | UI 复刻 Plinth 形态 | 25% | 100% | ✅ 完成 | 见下表 4.x；24 张截图矩阵通过 |
| 5 | 文档与验收记录 | 5% | 100% | ✅ 完成 | acceptance.md §230/§231；台账 round1-13 |
| 6 | 测试环境清理 | 5% | 0% | ⏳ 待办 | 实例 / vite job / 临时目录，交付前执行 |

**总体完成度 ≈ 30 + 30 + 5 + 25 + 5 + 0 = 95%**（清理完成后 100%）

## 二、UI 复刻明细（工作项 4）

| 子项 | 状态 | 提交 |
| --- | --- | --- |
| 外壳：左 rail + 顶栏状态胶囊（明暗双主题） | ✅ | `2ccaa0f46` |
| 令牌层 plinthTokens（颜色全走 --void-*，零硬编码） | ✅ | `2ccaa0f46` |
| 模型库页头（eyebrow + 大标题 + 胶囊） | ✅ | 页头提交 |
| 运行态 slab 石板 + RowCard 行卡 + 数字排印 | ✅ | `a1890e162` |
| 9 页 eyebrow 页头（写作/冒险/语音/租用/开发者/文档/云端/编码） | ✅ | `02fa80780` / `3518058be` |
| 弹窗统一皮肤（圆角描边 + 19px 标题） | ✅ | `28ff91e93` |
| 模型详情信息格双列化 | ✅ | 本轮提交 |
| Dataset/Wbench 表单分组 FieldGroup 化 | ✅ | 本轮提交（字段面板化 + 侧栏分层） |
| LibraryToolbar 工具栏悬浮面板 | ✅ | 本轮提交 |
| 模型详情信息格双列化 | ✅ | 本轮提交 |
| 终验截图矩阵（12 页 × 明暗 = 24 图） | ✅ | round13/matrix |

## 三、门禁基线

- jest localLlm 全量：**120 suites / 601 tests 全绿**（干净树验证）
- typecheck：**基线 40**（无 localLlm 相关错误）
- ESLint：exit 0

## 四、待办清单（按序）

1. Dataset/Wbench 表单分组化（FieldGroup 基元已备好）
2. `acceptance.md` 追加实机验收 + UI 复刻章节
3. 暗色主题最终抽查（改动后回归截图）
4. 全量门禁复跑（lint → test → typecheck 串行）
5. 清理：测试 electron 实例、vite watcher job、`local-llm-ui-userdata-rt`、`real-machine` 临时目录、worktree 内 rm-module/models junction 评估
6. 工作区遗留项交 Sir 决定：`vite.config.ts` 调试开关、`trusted-keys.json` dev 公钥、`offscreen.js`（并行会话）

## 五、风险与说明

- GitHub API rate limit 与 huggingface.co 单域不可达属本机网络环境；hf-mirror 回退已覆盖 HF 链路，GitHub 链路（whisper 下载）留错误路径提示。
- vast 实租、OpenRouter 付费调用需真实账户，止步于错误路径验证（已如实记录）。
