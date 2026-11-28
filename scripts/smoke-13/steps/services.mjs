// 13 步升级冒烟：步骤 7/9/10 LSP、relay、审批
import fs from 'node:fs';
import { StepSkip } from '../lib/types.mjs';
import { poll, safeJson } from '../lib/util.mjs';

/** LSP 跳过时的手工步骤 */
const LSP_MANUAL_STEPS = [
  '打开 设置 -> 语言服务，确认已安装并启用 TypeScript 语言服务',
  '在夹具工作区打开 src/lsp-error.ts，确认问题面板出现类型错误诊断',
];

/** relay 跳过时的手工步骤 */
const RELAY_MANUAL_STEPS = [
  '在外置浏览器安装并启用 Yuna 浏览器扩展',
  '等待约 12 秒，确认设置 -> 浏览器助手状态为 connected=true 且 versionMismatch=false',
];

/** 审批跳过时的手工步骤 */
const APPROVAL_MANUAL_STEPS = [
  '在设置中关闭工具自动放行策略',
  '发起一次写工具调用，确认审批卡出现，分别验证允许与拒绝两条路径',
];

/** 步骤 7 LSP 诊断 */
export const lspStep = {
  id: 7,
  name: 'LSP',
  async run(ctx) {
    // 语言服务状态
    const status = await ctx.rpc.workspace('workspace:lsp:manage', [{ op: 'status' }]);
    if (status?.ok !== true) {
      throw new Error(`LSP 状态查询失败: ${safeJson(status)}`);
    }
    // 服务条目
    const servers = Array.isArray(status.servers) ? status.servers : [];
    // 是否存在已启用且已安装的语言服务
    const available =
      status.enabled === true &&
      servers.some(
        (server) =>
          server?.enabled === true &&
          (server?.present === true || server?.status === 'installed' || typeof server?.installedVersion === 'string'),
      );
    if (!available) {
      throw new StepSkip('未安装/启用可用的 TypeScript 语言服务', LSP_MANUAL_STEPS);
    }
    // 打开含错误的文档
    const opened = await ctx.rpc.workspace('workspace:lsp:generic', [
      { op: 'docOpen', relPath: ctx.fixture.lspRelPath, text: ctx.fixture.lspContent },
    ]);
    if (opened?.ok !== true || opened?.handled !== true) {
      throw new Error(`LSP 文档打开未被处理: ${safeJson(opened)}`);
    }
    // 轮询诊断
    const diagnostics = await poll(
      () =>
        ctx.rpc
          .workspace('workspace:lsp:diagnostics', [ctx.fixture.lspRelPath])
          .catch((error) => ({ ok: false, error: String(error?.message ?? error) })),
      (value) => value?.ok === true && Array.isArray(value.diagnostics) && value.diagnostics.length > 0,
      30_000,
      1_000,
    );
    return { summary: `LSP 返回 ${diagnostics.diagnostics.length} 条诊断` };
  },
};

/** 步骤 9 浏览器 relay 状态 */
export const relayStep = {
  id: 9,
  name: 'relay',
  async run(ctx) {
    // relay 状态响应
    const result = await ctx.rpc.browserRelay('status');
    if (result?.ok !== true || !result.status) {
      throw new Error(`relay status 查询失败: ${safeJson(result)}`);
    }
    // 服务与扩展状态
    const service = result.status.service ?? {};
    const extension = result.status.extension ?? {};
    if (extension.installed !== true) {
      throw new StepSkip('浏览器 relay 扩展未安装', RELAY_MANUAL_STEPS);
    }
    if (service.running !== true || service.connected !== true) {
      throw new StepSkip(`relay 未连接（running=${String(service.running)} connected=${String(service.connected)}）`, RELAY_MANUAL_STEPS);
    }
    if (service.versionMismatch === true) {
      throw new Error('relay 版本不匹配（versionMismatch=true）');
    }
    return {
      summary: `relay 已连接，标签页 ${service.tabCount ?? 0} 个`,
      details: [`relayVersion=${service.relayVersion ?? '(空)'} extensionVersion=${service.extensionVersion ?? '(空)'}`],
    };
  },
};

/** 步骤 10 工具审批 */
export const approvalStep = {
  id: 10,
  name: '审批',
  async run(ctx) {
    // 是否出现审批卡
    let approvalSeen = false;
    // 审批卡 id
    let approvalId = '';
    // 回复结果
    const result = await ctx.send(
      '[SMOKE:APPROVAL] 请使用写文件工具创建 approval-ok.txt，内容为 SMOKE13-APPROVAL-OK。',
      {
        timeoutMs: 120_000,
        onPending: async (item) => {
          if (item?.kind !== 'tool_approval') {
            return;
          }
          approvalSeen = true;
          approvalId = typeof item.id === 'string' ? item.id : '';
          await ctx.rpc.chat('agent:toolApprovalRespond', [{ approvalId, approved: true }]);
        },
      },
    );
    // 等待文件落盘
    const fileOk = await poll(
      () => fs.existsSync(ctx.fixture.approvalFile),
      (exists) => exists === true,
      20_000,
      500,
    ).catch(() => false);
    // 文件内容
    const content = fileOk ? fs.readFileSync(ctx.fixture.approvalFile, 'utf8') : '';
    if (approvalSeen && fileOk && content.includes('SMOKE13-APPROVAL-OK')) {
      return {
        summary: `审批卡出现并放行 approvalId=${approvalId}`,
        details: [`reply=${result.text.slice(0, 100)}`],
      };
    }
    if (!approvalSeen && fileOk && content.includes('SMOKE13-APPROVAL-OK')) {
      throw new StepSkip('写工具未触发审批卡，可能被自动放行策略覆盖', APPROVAL_MANUAL_STEPS);
    }
    throw new Error(
      `审批链路异常: approvalSeen=${approvalSeen} fileOk=${String(fileOk)} reply=${result.text.slice(0, 120)} tail=${JSON.stringify((result.messages ?? []).slice(-2)).slice(0, 500)}`,
    );
  },
};
