import { GPTImageAgent } from './gptImage';
import { FluxImageAgent } from './fluxImage';
import { MidjourneyImageAgent } from './midjourneyImage';
import { SeedreamImageAgent } from './seedreamImage';

export * from './gptImage';
export * from './fluxImage';
export * from './midjourneyImage';
export * from './seedreamImage';

export const aiImageAgent = GPTImageAgent.getInstance();
export const fluxImageAgent = FluxImageAgent.getInstance();
export const midjourneyImageAgent = MidjourneyImageAgent.getInstance();
export const seedreamImageAgent = SeedreamImageAgent.getInstance();
