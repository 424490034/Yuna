// info 诊断检查注册表：目录收录的每个检查在此绑定实现（缺失项编译报错）

import { claudeLoginCheck } from './checks/claudeLogin';
import { installUpdateCheck } from './checks/installUpdate';
import { logsFindingsCheck } from './checks/logsFindings';
import { lspServersHealthCheck } from './checks/lspServersHealth';
import { mcpServersCheck } from './checks/mcpServers';
import { networkOnlineCheck } from './checks/networkOnline';
import { opencodeBootHealthCheck } from './checks/opencodeBootHealth';
import { storageDiskCheck } from './checks/storageDisk';
import { runtimeDependenciesCheck } from './checks/runtimeDependencies';
import { runtimeNodeVersionCheck } from './checks/runtimeNodeVersion';
import { modelsAvailableCheck } from './checks/runtimeModels';
import { skillHealthCheck } from './checks/runtimeSkills';
import { managedToolsCheck } from './checks/runtimeTools';
import type { DoctorCheckRegistry } from './types';

export const doctorCheckRegistry = {
  'runtime-managed-tools': managedToolsCheck,
  'runtime-claude-login': claudeLoginCheck,
  'runtime-node-version': runtimeNodeVersionCheck,
  'runtime-dependencies': runtimeDependenciesCheck,
  'runtime-models-available': modelsAvailableCheck,
  'runtime-skills-health': skillHealthCheck,
  'lsp-servers-health': lspServersHealthCheck,
  'opencode-boot-health': opencodeBootHealthCheck,
  'mcp-servers-connected': mcpServersCheck,
  'install-update-available': installUpdateCheck,
  'storage-disk-space': storageDiskCheck,
  'network-online': networkOnlineCheck,
  'logs-recent-findings': logsFindingsCheck,
} as const satisfies DoctorCheckRegistry;
