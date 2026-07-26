// info BuiltinAgentProvisioner - 内置 Agent 工作区资源供给器
// info 将打包的内置 Agent 模板(agent.json/.claude/skills/.claude/plugins.json)拷贝到工作区目录
// info Claude Agent SDK 会自动从 .claude/skills/ 发现技能、从 .claude/plugins.json 加载插件
// info 因此本供给器只需文件级拷贝,无需程序化注入

import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { aiLogger } from '../../../logger';

// info 内置 Agent 角色到模板目录名的映射
const ROLE_TO_TEMPLATE: Record<string, string> = {
  assistant: 'cherry-assistant',
  'skill-creator': 'skill-creator',
};

// info 内置 Agent 配置(从模板 agent.json 解析得到)
export interface BuiltinAgentConfig {
  // info Agent 显示名
  name?: string;
  // info 系统指令
  instructions?: string;
  // info 额外配置键值
  configuration?: Record<string, unknown>;
}

// info 解析模板目录绝对路径
// info 模板目录约定:userData/feature.agents.builtin/<templateName>/
// info 未识别的角色返回 undefined
function getTemplateDir(builtinRole: string): string | undefined {
  // info 查找角色对应的模板目录名
  const templateName = ROLE_TO_TEMPLATE[builtinRole];
  if (!templateName) {
    aiLogger.warn(
      `[BuiltinAgentProvisioner] 未知内置角色,跳过资源拷贝: ${builtinRole}`,
    );
    return undefined;
  }

  // info 模板根目录:userData 下 feature.agents.builtin 子目录
  return path.join(app.getPath('userData'), 'feature.agents.builtin', templateName);
}

// info 递归拷贝目录(自动创建目标父目录)
function copyDirSync(src: string, dest: string): void {
  // info 创建目标目录(含父目录)
  fs.mkdirSync(dest, { recursive: true });

  // info 遍历源目录所有条目(含类型信息)
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    // info 子目录递归拷贝,文件直接复制
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

// info 加载内置 Agent 定义(从模板 agent.json 读取)
// info 返回 undefined 表示角色未识别或模板缺失
export function loadBuiltinAgentDefinition(
  builtinRole: string,
): BuiltinAgentConfig | undefined {
  // info 解析模板目录
  const templateDir = getTemplateDir(builtinRole);
  if (!templateDir) return undefined;

  // info agent.json 路径
  const agentJsonPath = path.join(templateDir, 'agent.json');
  if (!fs.existsSync(agentJsonPath)) {
    aiLogger.error(
      `[BuiltinAgentProvisioner] 内置 Agent 定义文件未找到: ${agentJsonPath}`,
    );
    return undefined;
  }

  // info 解析 agent.json
  try {
    const raw = fs.readFileSync(agentJsonPath, 'utf-8');
    const parsed = JSON.parse(raw) as {
      name?: string;
      instructions?: string;
      configuration?: Record<string, unknown>;
    };

    return {
      name: parsed.name,
      instructions: parsed.instructions,
      configuration: parsed.configuration,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    aiLogger.error(
      `[BuiltinAgentProvisioner] 解析 agent.json 失败: ${message}`,
    );
    return undefined;
  }
}

// info 为内置 Agent 工作区装配模板资源
// info 将 .claude/skills/ 和 .claude/plugins.json 拷贝到工作区目录
// info SDK 自动发现这些文件,无需程序化注入
// info 参数:
// info   workspacePath - Agent 会话的工作区目录
// info   builtinRole - 内置角色标识('assistant' 或 'skill-creator')
// info 返回:解析后的 agent.json 配置,角色未识别或模板缺失时返回 undefined
export async function provisionBuiltinAgent(
  workspacePath: string,
  builtinRole: string,
): Promise<BuiltinAgentConfig | undefined> {
  // info 解析模板目录
  const templateDir = getTemplateDir(builtinRole);
  if (!templateDir) return undefined;

  // info 模板目录不存在时记录并返回
  if (!fs.existsSync(templateDir)) {
    aiLogger.error(
      `[BuiltinAgentProvisioner] 内置 Agent 模板目录不存在: ${templateDir}`,
    );
    return undefined;
  }

  try {
    // info 拷贝 .claude/ 目录(含 skills 和 plugins.json)
    const srcClaudeDir = path.join(templateDir, '.claude');
    const destClaudeDir = path.join(workspacePath, '.claude');

    // info 源 .claude 目录存在时执行拷贝
    if (fs.existsSync(srcClaudeDir)) {
      copyDirSync(srcClaudeDir, destClaudeDir);
      aiLogger.info(
        `[BuiltinAgentProvisioner] 已为内置 Agent 拷贝 .claude/ 目录: role=${builtinRole}, workspace=${workspacePath}`,
      );
    }

    // info 返回解析后的 agent.json 配置
    return loadBuiltinAgentDefinition(builtinRole);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    aiLogger.error(
      `[BuiltinAgentProvisioner] 装配内置 Agent 工作区失败: ${message}`,
    );
    return undefined;
  }
}

// info 判断工作区是否已完成装配(存在 .claude/skills 目录)
export function isProvisioned(workspacePath: string): boolean {
  return fs.existsSync(path.join(workspacePath, '.claude', 'skills'));
}
