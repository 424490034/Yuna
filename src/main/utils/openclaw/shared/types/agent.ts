// Shared types for agents

export interface AgentsSnapshot {
  agents: AgentSnapshot[];
  activeAgentId?: string | null;
}

export interface AgentSnapshot {
  id: string;
  name: string;
  description?: string;
  model?: string;
  provider?: string;
  status?: 'running' | 'stopped' | 'error';
}