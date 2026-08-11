import type { QuickAccessSkill } from '../types/skill';

/**
 * Fetch quick-access skills for the chat composer.
 *
 * v0.5.3 routes this through `hostApi.skills.quickAccess`, which yuan's IPC
 * layer does not yet wire. Until a yuan backend endpoint exists, this helper
 * resolves to an empty list so the composer renders without quick skills
 * rather than throwing. When the backend is wired, replace this body with
 * the real `hostApi.skills.quickAccess(input)` call.
 */
export async function fetchQuickAccessSkills(_input: {
  workspace?: string;
  agentDir?: string;
}): Promise<{ success: boolean; skills?: QuickAccessSkill[]; error?: string }> {
  return { success: true, skills: [] };
}
