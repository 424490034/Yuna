// info 由进程级 agent 注册表构造 mesh 公告状态：主代理 + 其子树子代理
import type { AgentRef } from '../registry/agentRegistryCore';
import type { MeshState, MeshSubagent } from './meshProtocolCore';

// info 注册表最小读接口（解耦具体实现）
export interface MeshRegistryView {
  // info 全部登记项
  list(): AgentRef[];
}

// info 选取最近活动的主代理（多线程进程也只有一个对外主代理）
export function resolveMeshMain(registry: MeshRegistryView): AgentRef | undefined {
  let main: AgentRef | undefined;
  for (const ref of registry.list()) {
    if (ref.kind !== 'main') {
      continue;
    }
    if (!main || ref.lastActivity > main.lastActivity) {
      main = ref;
    }
  }
  return main;
}

// info 取 mesh 主代理 id（远端简写 <pid> 的落点）
export function resolveMeshMainAgentId(registry: MeshRegistryView): string | undefined {
  return resolveMeshMain(registry)?.id;
}

// info 收集主代理子树内的子代理（按 parentId 逐层下钻，隔离同进程其他会话）
function collectSubagents(registry: MeshRegistryView, rootId: string): MeshSubagent[] {
  // info parentId -> 子代理
  const childrenOf = new Map<string, AgentRef[]>();
  for (const ref of registry.list()) {
    if (ref.kind !== 'sub' || !ref.parentId) {
      continue;
    }
    const siblings = childrenOf.get(ref.parentId) ?? [];
    siblings.push(ref);
    childrenOf.set(ref.parentId, siblings);
  }
  // info 广度优先遍历主代理子树
  const collected: MeshSubagent[] = [];
  const visited = new Set<string>([rootId]);
  const queue: string[] = [rootId];
  while (queue.length > 0) {
    const parentId = queue.shift() as string;
    for (const child of childrenOf.get(parentId) ?? []) {
      if (visited.has(child.id)) {
        continue;
      }
      visited.add(child.id);
      queue.push(child.id);
      if (!child.sessionFile) {
        continue;
      }
      collected.push({
        id: child.id,
        status: child.status,
        sessionFile: child.sessionFile,
        artifactsDir: child.artifactsDir,
      });
    }
  }
  return collected;
}

// info 构造当前实例的 mesh 公告状态（无主代理时为空状态）
export function buildMeshState(registry: MeshRegistryView): MeshState {
  const main = resolveMeshMain(registry);
  if (!main) {
    return { sessionFile: null, status: 'unknown', agents: [] };
  }
  return {
    sessionFile: main.sessionFile,
    status: main.status,
    agents: collectSubagents(registry, main.id),
  };
}
