// Shared types for skills/marketplace
// Stub: full types from ClawX v0.5.0

export interface Skill {
  id: string;
  name: string;
  description?: string;
  version?: string;
  enabled: boolean;
}

export interface MarketplaceSkill {
  id: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  downloads?: number;
  rating?: number;
}

export interface QuickAccessSkill {
  id: string;
  name: string;
  icon?: string;
  shortcut?: string;
}