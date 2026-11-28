// info mesh 宿主：按项目目录与设置接入统一守护进程 room，接入失败保持单实例总线
import * as path from 'node:path';

import { AgentRegistryCore } from '../registry/agentRegistryCore';
import { isTaskCrossInstanceEnabled } from './crossInstanceCore';
import { IrcBus } from './ircBusCore';
import { bindAgentMesh, type AgentMeshBinding } from './meshBindCore';
import type { MeshPeer } from './meshProtocolCore';
import { buildMeshState, resolveMeshMainAgentId } from './meshStateCore';
import type { SidecarSnapshot } from './sidecarCore';

// info 当前装配结果
let binding: AgentMeshBinding | undefined;

// info 已装配的项目目录（避免重复接入同一 room）
let activeProject: string | undefined;

// info 是否启用跨实例 mesh（task.crossInstance 缺省开启；IRC 总线关闭或显式关闭时退出）
export function isAgentMeshEnabled(settings: Record<string, unknown> | undefined): boolean {
  return isTaskCrossInstanceEnabled(settings);
}

// info 本实例 pid（跨实例归属标注；与进程一致）
export function getAgentMeshPid(): number {
  return process.pid;
}

// info 当前项目内的其他实例（未接入时为空）
export function listAgentMeshPeers(): MeshPeer[] {
  return binding?.mesh.peers() ?? [];
}

// info 按 pid 取其他实例（未接入/自身/未知返回 undefined）
export function getAgentMeshPeer(pid: number): MeshPeer | undefined {
  return binding?.mesh.peer(pid);
}

// info 读取远端实例已发布子代理产物（未接入或缺失返回 undefined）
export function readAgentMeshPeerOutput(
  pid: number,
  agentId: string,
): Promise<SidecarSnapshot | undefined> {
  return binding?.mesh.readPeerOutput(pid, agentId) ?? Promise.resolve(undefined);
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
