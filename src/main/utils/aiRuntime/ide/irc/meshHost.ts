// info mesh 宿主：按项目目录与设置接入统一守护进程 room，接入失败保持单实例总线
import * as path from 'node:path';

import { AgentRegistryCore } from '../registry/agentRegistryCore';
import { IrcBus } from './ircBusCore';
import { bindAgentMesh, type AgentMeshBinding } from './meshBindCore';
import { buildMeshState, resolveMeshMainAgentId } from './meshStateCore';

// info 当前装配结果
let binding: AgentMeshBinding | undefined;

// info 已装配的项目目录（避免重复接入同一 room）
let activeProject: string | undefined;

// info 是否启用跨实例 mesh（需 IRC 开启且显式开启 irc.mesh；缺省关闭）
export function isAgentMeshEnabled(settings: Record<string, unknown> | undefined): boolean {
  if (settings?.['irc.enabled'] === false) {
    return false;
  }
  const raw = settings?.irc;
  if (raw === false) {
    return false;
  }
  if (raw !== null && typeof raw === 'object' && (raw as { enabled?: unknown }).enabled === false) {
    return false;
  }
  if (settings?.['irc.mesh'] === true) {
    return true;
  }
  return raw !== null && typeof raw === 'object' && (raw as { mesh?: unknown }).mesh === true;
}

// info 宿主接入参数
export interface EnsureAgentMeshOptions {
  // info 当前项目目录（非绝对路径不接入）
  projectDir: string | null;
  // info IRC 设置快照
  settings: Record<string, unknown> | undefined;
}

// info 按需接入 mesh（幂等；同一项目只接入一次）
export function ensureAgentMeshWired(options: EnsureAgentMeshOptions): void {
  const projectDir = options.projectDir;
  if (!projectDir || !path.isAbsolute(projectDir)) {
    return;
  }
  if (!isAgentMeshEnabled(options.settings)) {
    disposeAgentMesh();
    return;
  }
  if (activeProject === projectDir && binding) {
    return;
  }
  disposeAgentMesh();
  activeProject = projectDir;
  void startAgentMesh(projectDir);
}

// info 释放当前装配
export function disposeAgentMesh(): void {
  binding?.dispose();
  binding = undefined;
  activeProject = undefined;
}

// info 测试重置（释放装配）
export function resetAgentMeshForTests(): void {
  disposeAgentMesh();
}

// info 延迟连接统一守护进程并完成总线接线
async function startAgentMesh(projectDir: string): Promise<void> {
  try {
    const { getUnifiedDaemonClient } = await import('../services/daemon/unified/appRuntime');
    const client = getUnifiedDaemonClient();
    const registry = AgentRegistryCore.global();
    const created = bindAgentMesh({
      projectDir,
      client,
      source: {
        mainAgentId: () => resolveMeshMainAgentId(registry),
        state: () => buildMeshState(registry),
        subscribe: (listener) => registry.onChange(() => listener()),
      },
      bus: IrcBus.global(),
    });
    // info 异步启动期间项目/设置可能已切换：陈旧装配立即释放
    if (activeProject !== projectDir) {
      created.dispose();
      return;
    }
    binding = created;
  } catch {
    // info 守护进程不可用：保持现有单实例 IRC 总线
    if (activeProject === projectDir) {
      binding = undefined;
      activeProject = undefined;
    }
  }
}
