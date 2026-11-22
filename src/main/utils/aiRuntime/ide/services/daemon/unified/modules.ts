/**
 * modules — 内建单位模块注册表。
 *
 * MCP、dsm、Browser Relay、speech 与 agents mesh 在此登记；守护进程启动时
 * 会把注册表交给单位表，模块自身不再管理空闲与查找。
 */

import { agentMeshModule } from '../../../irc/meshAgentsModuleCore';
import { speechDaemonModule } from '../../../voice/speechDaemonModule';
import { browserRelayDaemonModule } from '../../../browser/browserRelayDaemonModule';
import { disasmDaemonModule } from '../../../disasm/daemonModule';
import { mcpDaemonModule } from '../../../../mcp/host/daemonModule';
import type { DaemonModule } from './module';

/** 内建模块（并集注册，按内容分组） */
export const DAEMON_MODULES: readonly DaemonModule[] = [
	agentMeshModule,
	browserRelayDaemonModule,
	disasmDaemonModule,
	mcpDaemonModule,
	speechDaemonModule,
];
