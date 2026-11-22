/**
 * modules — 内建单位模块注册表。
 *
 * MCP、反汇编、Browser Relay 等模块接入时在此登记；守护进程启动时
 * 会把注册表交给单位表，模块自身不再管理空闲与查找。
 */

import { agentMeshModule } from '../../../irc/meshAgentsModuleCore';
import { speechDaemonModule } from '../../../voice/speechDaemonModule';
import type { DaemonModule } from './module';

/** 内建模块（按需按字母追加） */
export const DAEMON_MODULES: readonly DaemonModule[] = [agentMeshModule, speechDaemonModule];
