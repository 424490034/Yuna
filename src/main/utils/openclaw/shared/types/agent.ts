// Shared types for agent snapshots
// Stub: full types from ClawX v0.5.0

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