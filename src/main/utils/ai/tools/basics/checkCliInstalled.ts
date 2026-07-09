// info checkCliInstalled 工具 — 检查指定 CLI 是否已安装
// info D5: 添加 outputSchema + strict + toModelOutput，统一返回 toolOk/toolError
import * as z from 'zod';
import { spawn } from 'node:child_process';
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { toolError, toolOk } from '../_shared/toolResult';

/** checkCliInstalled 工具参数 */
type CheckCliInstalledParams = {
  cliName: string;
};

/** 参数 Schema */
const parameters = z.object({
  cliName: z.string().describe('要检查的 CLI 名称，如 claude 或 opencode'),
});

// info cliName 白名单校验 — 防止 shell 注入（Windows 上 shell:true 时 cliName 经 cmd.exe 解析）
// info 仅允许字母、数字、点、短横线、下划线
function isValidCliName(name: string): boolean {
  return /^[a-zA-Z0-9._-]+$/.test(name);
}

// info 运行 <cliName> --version 检查安装状态
// info Windows 关键修复：npm/pnpm 全局安装的 CLI 实际是 .cmd 包装器（claude.cmd / opencode.cmd）
// info spawn 不带 shell:true 无法找到 .cmd 文件，会触发 ENOENT → 误报"未安装"
// info 解决方案：Windows 上启用 shell:true，由 cmd.exe 查找 .cmd/.exe/.bat
function runVersionCheck(cliName: string): Promise<{ installed: boolean; version?: string }> {
  // info 校验 cliName 防注入
  if (!isValidCliName(cliName)) {
    return Promise.resolve({ installed: false });
  }

  const isWindows = process.platform === 'win32';

  return new Promise((resolve) => {
    const child = spawn(cliName, ['--version'], {
      windowsHide: true,
      timeout: 10000,
      shell: isWindows, // info Windows 上启用 shell 以查找 .cmd/.bat 包装器
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (buf: Buffer) => { stdout += buf.toString(); });
    child.stderr.on('data', (buf: Buffer) => { stderr += buf.toString(); });

    child.on('error', (err: NodeJS.ErrnoException) => {
      // info ENOENT 表示未找到，其他错误也按未安装处理
      if (err.code === 'ENOENT') {
        resolve({ installed: false });
      } else {
        resolve({ installed: false });
      }
    });

    child.on('close', (code: number | null) => {
      if (code === 0) {
        const versionLine = (stdout || stderr).split(/\r?\n/).find((line) => line.trim());
        resolve({ installed: true, version: versionLine?.trim() });
      } else {
        resolve({ installed: false });
      }
    });
  });
}

// info D5: 检查 CLI 安装状态成功输出 Schema — 含安装状态、版本、提示
const checkCliInstalledSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.object({
    installed: z.boolean().describe('是否已安装'),
    cliName: z.string().describe('CLI 工具名称'),
    version: z.string().optional().describe('已安装版本（installed=true 时存在）'),
    hint: z.string().optional().describe('未安装时的提示信息'),
  }),
});

// info D5: 检查 CLI 安装状态错误输出 Schema — 参数缺失
const checkCliInstalledErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
});

// info D5: 检查 CLI 安装状态输出 Schema — union 表达成功/失败二态
export const checkCliInstalledOutputSchema = z.union([
  checkCliInstalledSuccessSchema,
  checkCliInstalledErrorSchema,
]);

// info D5: 检查 CLI 安装状态输出类型
export type CheckCliInstalledOutput = z.infer<typeof checkCliInstalledOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isCheckCliInstalledError(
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
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 details 让模型看到结构化安装状态
function checkCliInstalledModelOutput(output: unknown): ToolModelOutput {
  if (isCheckCliInstalledError(output)) {
    return { type: 'text', value: `检查 CLI 安装状态失败: ${output.message}` };
  }
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

// info checkCliInstalled 工具定义
export const checkCliInstalled: AnyAgentTool<CheckCliInstalledParams> = {
  name: 'checkCliInstalled',
  description:
    '检查指定的 CLI 工具（如 claude、opencode）是否已安装在系统 PATH 中。返回 installed 状态和 version 信息。',
  parameters,
  // info D5: 输出 schema 约束 — 让 provider 做结构化输出
  outputSchema: checkCliInstalledOutputSchema,
  // info D5: 启用 provider 级 constrained decoding
  strict: true,
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => checkCliInstalledModelOutput(output),
  execute: async (params) => {
    const cliName = String(params.cliName || '').trim();
    // info D5: 返回原始 error（不含"错误："前缀），由 toModelOutput 统一加前缀
    if (!cliName) {
      return toolError({ message: 'cliName 不能为空' });
    }

    const result = await runVersionCheck(cliName);

    // info D5: 返回 toolOk 包装（不再返回 JSON.stringify），让 outputSchema 能约束返回结构
    return toolOk({
      summary: result.installed ? '已安装' : '未安装',
      details: {
        installed: result.installed,
        cliName,
        ...(result.version ? { version: result.version } : {}),
        ...(result.installed
          ? {}
          : { hint: `${cliName} 未安装。请使用 installCli 工具引导用户安装。` }),
      },
    });
  },
};
