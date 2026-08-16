// info W2 冒烟脚本：node 直跑（tsx），读真实磁盘配置验证对账提取 + 登录探测 + 版本探测
// info 只读不写：不修改任何配置文件，不触发安装
// info 运行：npx tsx scripts/smoke-code-cli.ts

import { getCliConfigTargets } from '../src/shared/types/codeCli';
import { readAllConfigFiles } from '../src/main/utils/aiRuntime/codeCli/configWriter';
import { extractConnectionFromFiles } from '../src/main/utils/nodeServer/server/ai/codeCli/connectionAudit';
import { checkClaudeLogin } from '../src/main/utils/aiRuntime/codeCli/claudeLogin';
import { getInstalledVersion } from '../src/main/utils/aiRuntime/codeCli/packageManager';
import { CODE_CLI_TOOL_PRESETS } from '../src/shared/data/presets/codeCliTools';

async function main(): Promise<void> {
  console.log('=== W2 冒烟测试（真实磁盘，只读）===\n');

  // info 1. 各 CLI 磁盘配置提取
  console.log('[1] 连接对账提取（extractConnectionFromFiles）');
  for (const tool of CODE_CLI_TOOL_PRESETS) {
    const targets = getCliConfigTargets(tool.id);
    if (!targets) {
      console.log(`  - ${tool.id}: 非文件配置工具，跳过`);
      continue;
    }
    const files = await readAllConfigFiles(targets);
    const onDisk = extractConnectionFromFiles(tool.id, files);
    const fileCount = Object.values(files).filter(Boolean).length;
    const baseUrl = onDisk.baseUrl ?? '（无）';
    const model = onDisk.model ?? '（无）';
    console.log(`  - ${tool.id}: 读到 ${fileCount}/${targets.length} 个文件 | baseUrl=${baseUrl} | model=${model}`);
  }

  // info 2. Claude 登录探测
  console.log('\n[2] Claude 登录探测（checkClaudeLogin）');
  const login = await checkClaudeLogin();
  const state = login.loggedIn ? '已登录' : '未登录';
  console.log(`  - 状态: ${state}（来源: ${login.source}，平台: ${process.platform}）`);

  // info 3. 各工具安装版本探测（不触发安装）
  console.log('\n[3] 安装版本探测（getInstalledVersion，只探测不安装）');
  for (const tool of CODE_CLI_TOOL_PRESETS) {
    try {
      const version = await getInstalledVersion(tool);
      console.log(`  - ${tool.id}: ${version ?? '未安装'}`);
    } catch (error) {
      console.log(`  - ${tool.id}: 探测异常（${(error as Error).message}）`);
    }
  }

  console.log('\n=== 冒烟完成 ===');
}

void main();
