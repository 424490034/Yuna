/**
 * 消息路由绑定图数据接口
 * 返回路由可视化图数据
 */
import { readOpenClawConfig } from '../../../../openclaw/utils/channel-config';
import { listConfiguredChannels } from '../../../../openclaw/utils/channel-config';
import { listAgentsSnapshot } from '../../../../openclaw/utils/agent-config';
import type { LogicFuncProps } from '../../../router';
import {
  isChannelBinding,
  CHANNEL_NAMES,
  getBindingsFromConfig,
} from './types';

/* 图节点 */
interface GraphNode {
  id: string;
  label: string;
  type: 'agent' | 'channel' | 'binding';
  status?: string;
  icon?: string;
}

/* 图边 */
interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  animated?: boolean;
}

/* 图数据 */
interface BindingGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/* 响应类型 */
interface GraphResponse {
  success: boolean;
  graph: BindingGraphData;
  error?: string;
}

/* 获取路由图数据 */
export default async function getBindingGraph(
  _props: LogicFuncProps<Record<string, unknown>, unknown>,
): Promise<GraphResponse> {
  try {
    const config = await readOpenClawConfig();
    const channels = await listConfiguredChannels();
    const agents = await listAgentsSnapshot();

    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    const nodeIds = new Set<string>();

    /* 添加 Agent 节点 */
    for (const agent of agents.agents) {
      const agentId = agent.id || 'default';
      if (!nodeIds.has(`agent-${agentId}`)) {
        nodes.push({
          id: `agent-${agentId}`,
          label: agent.name || agentId,
          type: 'agent',
          status: 'active',
        });
        nodeIds.add(`agent-${agentId}`);
      }
    }

    /* 添加 Channel 节点 */
    for (const channel of channels) {
      if (!nodeIds.has(`channel-${channel}`)) {
        nodes.push({
          id: `channel-${channel}`,
          label: CHANNEL_NAMES[channel] || channel,
          type: 'channel',
          status: 'connected',
        });
        nodeIds.add(`channel-${channel}`);
      }
    }

    /* 添加绑定关系 */
    const bindings = getBindingsFromConfig(config);

    bindings.forEach((binding, index) => {
      if (isChannelBinding(binding)) {
        const bindingId = `binding-${index}`;
        const agentId = binding.agentId;
        const channel = binding.match.channel;

        /* 确保 Agent 节点存在 */
        if (!nodeIds.has(`agent-${agentId}`)) {
          nodes.push({
            id: `agent-${agentId}`,
            label: agentId,
            type: 'agent',
            status: 'active',
          });
          nodeIds.add(`agent-${agentId}`);
        }

        /* 确保 Channel 节点存在 */
        if (!nodeIds.has(`channel-${channel}`)) {
          nodes.push({
            id: `channel-${channel}`,
            label: CHANNEL_NAMES[channel] || channel,
            type: 'channel',
            status: 'connected',
          });
          nodeIds.add(`channel-${channel}`);
        }

        /* 添加绑定节点 */
        nodes.push({
          id: bindingId,
          label: `绑定 #${index + 1}`,
          type: 'binding',
        });

        /* 添加边：Channel -> Binding */
        edges.push({
          id: `edge-${channel}-${bindingId}`,
          source: `channel-${channel}`,
          target: bindingId,
          label: '消息流入',
          animated: true,
        });

        /* 添加边：Binding -> Agent */
        edges.push({
          id: `edge-${bindingId}-${agentId}`,
          source: bindingId,
          target: `agent-${agentId}`,
          label: '路由到',
        });
      }
    });

    const graph: BindingGraphData = { nodes, edges };

    return { success: true, graph };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      graph: { nodes: [], edges: [] },
    };
  }
}
