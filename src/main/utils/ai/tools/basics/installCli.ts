// info installCli 工具 — 引导用户安装指定 CLI 工具
// info D5: 添加 outputSchema + strict + toModelOutput，统一返回 toolOk/toolError
// info 用户拒绝安装是正常状态（非错误），用 toolOk 包装；仅参数错误用 toolError
import * as z from 'zod';
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { toolError, toolOk } from '../_shared/toolResult';
import { requestConfirmation } from '../../utils/interaction';
import { openInBrowser } from '../../../windowOrder';

/** installCli 工具参数类型 */
type InstallCliParams = {
  cliName: string;
};

/** 安装地址映射 */
const INSTALL_URLS: Record<string, string> = {
  claude: 'https://docs.anthropic.com/en/docs/claude-code/overview',
  opencode: 'https://opencode.ai/docs/installation',
};

/** 参数 Schema */
const parameters = z.object({
  cliName: z.string().describe('要安装的 CLI 名称，如 claude 或 opencode'),
});

// info D5: 安装 CLI 成功输出 Schema — 含 CLI 名称和安装指引 URL
const installCliSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.object({
    cliName: z.string().describe('CLI 工具名称'),
    installUrl: z.string().describe('安装指引页面 URL'),
  }),
});

// info D5: 安装 CLI 错误输出 Schema — 参数缺失/不支持的 CLI
const installCliErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
});

// info D5: 安装 CLI 输出 Schema — union 表达成功/失败二态
export const installCliOutputSchema = z.union([
  installCliSuccessSchema,
  installCliErrorSchema,
]);

// info D5: 安装 CLI 输出类型
export type InstallCliOutput = z.infer<typeof installCliOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isInstallCliError(
  output: unknown,
): output is { status: 'error'; message: string } {
  if (typeof output !== 'object' || output === null) return false;
  return (
    'status' in output &&
    (output as { status: unknown }).status === 'error' &&
    'message' in output
  );
}

// info D5: 把 execute 返回值转为模型可见内容
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 details 让模型看到结构化安装信息
function installCliModelOutput(output: unknown): ToolModelOutput {
  if (isInstallCliError(output)) {
    return { type: 'text', value: `安装 CLI 失败: ${output.message}` };
  }
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

// info installCli 工具定义
export const installCli: AnyAgentTool<InstallCliParams> = {
  name: 'installCli',
  description:
    '引导用户安装指定的 CLI 工具（如 claude、opencode）。如果工具未安装，会弹出确认对话框，确认后打开官方安装指引页面。',
  parameters,
  // info D5: 输出 schema 约束 — 让 provider 做结构化输出
  outputSchema: installCliOutputSchema,
  // info D5: 启用 provider 级 constrained decoding
  strict: true,
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => installCliModelOutput(output),
  execute: async (params) => {
    const cliName = String(params.cliName || '').trim();
    // info D5: 返回原始 error（不含"错误："前缀），由 toModelOutput 统一加前缀
    if (!cliName) {
      return toolError({ message: 'cliName 不能为空' });
    }

    const installUrl = INSTALL_URLS[cliName];
    if (!installUrl) {
      // info D5: 返回原始 error（不含"错误："前缀）
      return toolError({
        message: `不支持的 CLI 工具 "${cliName}"。目前支持: ${Object.keys(INSTALL_URLS).join(', ')}。`,
      });
    }

    const confirmed = await requestConfirmation(`是否需要安装 ${cliName}？`, {
      operation: `安装 ${cliName}`,
      details: `系统未检测到 ${cliName} 命令。确认后将打开 ${cliName} 官方安装指引页面；安装完成后请重新发起对话。`,
    });

    // info D5: 用户拒绝是正常状态（非错误），用 toolOk 包装
    if (!confirmed) {
      return toolOk({
        summary: '用户拒绝安装',
        details: {
          cliName,
          installUrl,
        },
      });
    }

    await openInBrowser(installUrl);
    // info D5: 返回 toolOk 包装（不再返回纯字符串）
    return toolOk({
      summary: '已打开安装指引',
      details: {
        cliName,
        installUrl,
      },
    });
  },
  category: 'system',
};
