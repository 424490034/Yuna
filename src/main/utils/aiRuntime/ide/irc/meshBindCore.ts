// info mesh 装配：把实例 mesh 接到本地 IRC 总线，远端地址经路由钩子分流
import type { IrcDeliveryReceipt, IrcMessage } from './ircBusCore';
import { AgentMesh, type MeshAgentSource, type MeshDaemonClient } from './meshCore';

// info 总线最小接线面（IrcBus 实现）
export interface AgentMeshBus {
  // info 设置/解除跨实例路由钩子
  setRemoteRouter(router: ((message: IrcMessage) => Promise<IrcDeliveryReceipt> | undefined) | undefined): void;
  // info 本地/远端统一发送入口
  send(message: Omit<IrcMessage, 'id' | 'ts'>): Promise<IrcDeliveryReceipt>;
}

// info 装配选项
export interface BindAgentMeshOptions {
  // info 项目目录
  projectDir: string;
  // info 守护进程客户端
  client: MeshDaemonClient;
  // info 本实例 agent 状态源
  source: MeshAgentSource;
  // info 本地 IRC 总线
  bus: AgentMeshBus;
  // info 本实例 pid（缺省进程 pid；测试可注入）
  pid?: number;
}

// info 装配结果
export interface AgentMeshBinding {
  // info 实例侧 mesh
  mesh: AgentMesh;
  // info 解除路由并停止 mesh
  dispose(): void;
}

// info 建立 mesh 与本地总线的双向接线
export function bindAgentMesh(options: BindAgentMeshOptions): AgentMeshBinding {
  const mesh = new AgentMesh({
    projectDir: options.projectDir,
    client: options.client,
    source: options.source,
    deliverLocal: (message) => options.bus.send(message),
    ...(options.pid !== undefined ? { pid: options.pid } : {}),
  });
  // info 远端地址先交给 mesh；本地目标由 mesh 返回 undefined 后继续本地投递
  options.bus.setRemoteRouter((message) => mesh.routeRemote(message));
  void mesh.start();
  return {
    mesh,
    dispose: () => {
      options.bus.setRemoteRouter(undefined);
      mesh.stop();
    },
  };
}
