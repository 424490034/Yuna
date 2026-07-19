// Shared types for cron jobs
// Stub: full types from ClawX v0.5.0

export interface CronJob {
  id: string;
  name: string;
  schedule: string;
  agentId: string;
  task: string;
  enabled: boolean;
  lastRun?: string;
  nextRun?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CronJobCreateInput {
  name: string;
  schedule: string;
  agentId: string;
  task: string;
  enabled?: boolean;
}

export interface CronJobUpdateInput {
  name?: string;
  schedule?: string;
  agentId?: string;
  task?: string;
  enabled?: boolean;
}