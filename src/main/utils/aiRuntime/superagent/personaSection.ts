// info Super-agent 人设段：适用范围勾选「Harness 调度」时，orchestrator/worker 系统提示追加当前生效人设
// info 每轮重算（轮次低频，不做指纹缓存）；读取失败返回空串，不影响轮次派发

/**
 * 构建 Super-agent 轮的人设提示词段。
 * @param workspaceKey 工作区键（orchestrator 传空串走全局生效人设；worker 传其工作根可命中工作区 targets）
 * @returns 人设提示词段；未勾选 Harness 或读取失败返回空串
 */
export async function buildHarnessPersonaSection(
  workspaceKey: string | undefined,
): Promise<string> {
  try {
    const [{ getPersonaApplyScopes, resolveEffectivePersonaState }, { buildPersonaPromptSection }] =
      await Promise.all([
        import('../ide/persona/personaService'),
        import('../ide/persona/personaPrompt'),
      ]);
    const scopes = await getPersonaApplyScopes();
    if (!scopes.harness) {
      return '';
    }
    const state = await resolveEffectivePersonaState(workspaceKey);
    return buildPersonaPromptSection({ config: state.config, files: state.files });
  } catch {
    return '';
  }
}
