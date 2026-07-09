import { GPTVideoAgent } from './gptVideo';
import { KlingVideoAgent } from './klingVideo';
import { VeoVideoAgent } from './veoVideo';
import { SeedanceVideoAgent } from './seedanceVideo';

export * from './gptVideo';
export * from './klingVideo';
export * from './veoVideo';
export * from './seedanceVideo';

export const aiVideoAgent = GPTVideoAgent.getInstance();
export const klingVideoAgent = KlingVideoAgent.getInstance();
export const veoVideoAgent = VeoVideoAgent.getInstance();
export const seedanceVideoAgent = SeedanceVideoAgent.getInstance();
