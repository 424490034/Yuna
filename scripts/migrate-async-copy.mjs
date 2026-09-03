// Async 迁移 — 精确清单重建复制（Node 版，UTF-8 安全，显式建目录）
import fs from 'node:fs';
import path from 'node:path';

const src = 'd:/code/Async/src';
const base = 'd:/code/me/yuan-platform/src/renderer/packages/ide/src/features/async';
const c = path.join(base, 'components');

for (const g of ['shell', 'panel', 'sidebar', 'editor', 'menus', 'common', 'settings']) {
  fs.mkdirSync(path.join(c, g), { recursive: true });
}
fs.mkdirSync(path.join(c, 'editor', 'terminalShared'), { recursive: true });
fs.mkdirSync(path.join(base, 'hooks'), { recursive: true });
fs.mkdirSync(path.join(base, 'utils'), { recursive: true });
fs.mkdirSync(path.join(base, 'types'), { recursive: true });

const cp = (from, toDir, name) => fs.copyFileSync(path.join(from, name), path.join(toDir, name));
const cpList = (fromDir, toDir, list) => {
  let n = 0;
  for (const f of list) {
    cp(fromDir, toDir, f);
    n++;
  }
  return n;
};

// shell = app/ 全部非 test + 根级 4 件
const appFiles = fs.readdirSync(path.join(src, 'app')).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes('.test.'));
let total = 0;
total += cpList(path.join(src, 'app'), path.join(c, 'shell'), appFiles);
total += cpList(src, path.join(c, 'shell'), ['AppMenubar.tsx', 'AppContext.tsx', 'ComposerActionsContext.tsx', 'AppErrorBoundary.tsx']);

total += cpList(src, path.join(c, 'panel'), [
  'AgentChatPanel.tsx', 'AgentSessionPanel.tsx', 'ChatMarkdown.tsx', 'ChatComposer.tsx', 'ComposerRichInput.tsx', 'UserMessageRich.tsx',
  'AgentReviewPanel.tsx', 'AgentFileChanges.tsx', 'AgentBottomTodoPanel.tsx', 'AgentActivityGroup.tsx', 'AgentPreflightShell.tsx',
  'PreflightThinkingItem.tsx', 'AgentCommandCard.tsx', 'AgentCommandPermissionDropdown.tsx', 'AgentDiffCard.tsx', 'AgentStreamingFenceCard.tsx',
  'AgentEditCard.tsx', 'AgentResultCard.tsx', 'ComposerThoughtBlock.tsx', 'ComposerContextMeter.tsx', 'ComposerGitBranchRow.tsx',
  'PlanReviewPanel.tsx', 'TeamPlanReviewPanel.tsx', 'TeamPlanRevisionCard.tsx', 'TeamRoleWorkflowPanel.tsx', 'TeamExpertCard.tsx',
  'TeamSessionView.tsx', 'TeamWorkflowTimelineCard.tsx', 'ToolApprovalCard.tsx', 'PlanQuestionDialog.tsx', 'UserInputRequestDialog.tsx',
  'SkillScopeDialog.tsx', 'RuleWizardDialog.tsx', 'SubagentScopeDialog.tsx', 'AgentMistakeLimitDialog.tsx', 'SlashCommandsHelpPop.tsx',
]);

total += cpList(src, path.join(c, 'sidebar'), [
  'AgentLeftSidebar.tsx', 'AgentRightSidebar.tsx', 'EditorLeftSidebar.tsx', 'WorkspaceExplorer.tsx', 'AgentFilePreviewPanel.tsx', 'OpenWorkspaceModal.tsx',
]);

total += cpList(src, path.join(c, 'editor'), [
  'EditorMainPanel.tsx', 'EditorTabBar.tsx', 'EditorFileBreadcrumb.tsx', 'EditorSettingsPanel.tsx', 'PtyTerminalView.tsx', 'DrawerPtyTerminal.tsx',
]);

total += cpList(src, path.join(c, 'menus'), [
  'MenubarFileMenu.tsx', 'MenubarWindowMenu.tsx', 'ComposerAtMenu.tsx', 'ComposerPlusMenu.tsx', 'ComposerSkillMenu.tsx', 'ComposerSlashMenu.tsx', 'GitBranchPickerDropdown.tsx', 'ModelPickerDropdown.tsx',
]);

total += cpList(src, path.join(c, 'common'), [
  'BrandLogo.tsx', 'AboutDialog.tsx', 'quickOpenPalette.tsx', 'devProfiler.tsx', 'VoidSelect.tsx', 'gitBadge.tsx', 'icons.tsx', 'fileTypeIcons.tsx', 'AnimatedHeightReveal.tsx', 'TeamRoleAvatar.tsx', 'GitScmVirtualLists.tsx',
]);

total += cpList(src, path.join(c, 'settings'), [
  'SettingsPage.tsx', 'SettingsAgentPanel.tsx', 'SettingsAgentBehaviorPanel.tsx', 'SettingsIndexingPanel.tsx', 'SettingsMcpPanel.tsx',
  'SettingsAppearancePanel.tsx', 'SettingsUsageStatsPanel.tsx', 'SettingsAutoUpdatePanel.tsx', 'SettingsTeamPanel.tsx', 'SettingsBotsPanel.tsx',
  'SettingsBrowserPanel.tsx', 'SettingsPluginsPanel.tsx', 'SettingsBrowserFingerprintEditor.tsx', 'SettingsMcpJsonEditor.tsx',
]);

const tsFiles = fs.readdirSync(path.join(src, 'terminalWindow')).filter((f) => /^terminal(Hotkey|Settings|Runtime|Notice|ProfileSelectorRecents)/.test(f) && /\.(ts|tsx)$/.test(f) && !f.includes('.test.'));
total += cpList(path.join(src, 'terminalWindow'), path.join(c, 'editor', 'terminalShared'), tsFiles);

// hooks = src/hooks 全部非 test + 根级 4 个 hook
const hookFiles = fs.readdirSync(path.join(src, 'hooks')).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes('.test.'));
total += cpList(path.join(src, 'hooks'), path.join(base, 'hooks'), hookFiles);
total += cpList(src, path.join(base, 'hooks'), ['useTypewriter.ts', 'useComposerAtMention.ts', 'useComposerSkillInvoke.ts', 'useComposerSlashCommand.ts']);

// utils 显式清单
total += cpList(src, path.join(base, 'utils'), [
  'streamingStore.ts', 'liveAgentBlocks.ts', 'streamInflightSnapshot.ts', 'composerSegments.ts', 'composerAtMention.ts', 'composerRichDom.ts',
  'composerSlashCommands.ts', 'composerSkillInvocations.ts', 'messageParts.ts', 'agentChatSegments.ts', 'agentStructuredMessage.ts',
  'planParser.ts', 'planDraft.ts', 'planExecutedKey.ts', 'agentFileChangesCompute.ts', 'agentFileChangesFromGit.ts', 'agentFileChangesPersist.ts',
  'agentFilePreviewDiff.ts', 'agentFilePreviewShiki.ts', 'agentResultMonaco.ts', 'contextMeterFormat.ts', 'workspaceRootKey.ts', 'workspaceUri.ts',
  'appDiffUtils.ts', 'threadReloadSkip.ts', 'gitAvailability.ts', 'gitRemoteUrl.ts', 'modelCatalog.ts', 'providerIdentitySettings.ts',
  'agentSegmentDebug.ts', 'agentTurnFocus.ts', 'preflightSplit.ts', 'subAgentChatProjection.ts', 'teamChatTimeline.ts', 'teamWorkflowItems.ts',
  'teamWorkflowText.ts', 'teamModelValidation.ts', 'teamPresetCatalog.ts', 'teamAvatarSeed.ts', 'teamRoleAvatarUrls.ts', 'autoReplyLanguageRule.ts',
  'monacoSetup.ts', 'monacoEnvironment.ts', 'colorMode.ts', 'useAppColorScheme.ts', 'useDomColorScheme.ts', 'initialWindowTheme.ts',
  'appearanceSettings.ts', 'editorInlineDiff.ts', 'editorMarkdownView.ts', 'tabCloseDebug.ts', 'bootSplash.ts', 'anchorPopoverLayout.ts',
  'caretRectSnapshot.ts', 'pretextLayout.ts', 'textareaCaretCoords.ts', 'browserFingerprintPresets.ts', 'browserFingerprintStealth.ts',
  'browserSidebarConfig.ts', 'browserHookScript.ts',
]);
// main-src 指纹工具
total += cpList('d:/code/Async/main-src/browser', path.join(base, 'utils'), ['browserFingerprintNormalize.ts', 'browserStealthDefaults.ts']);

// types 显式清单（手写件不覆盖）
total += cpList(src, path.join(base, 'types'), [
  'threadTypes.ts', 'ipcTypes.ts', 'agentSessionTypes.ts', 'mcpTypes.ts', 'pluginRuntimeTypes.ts', 'pluginMarketplaceTypes.ts',
  'slashExecutableTypes.ts', 'shellPermissionMode.ts', 'agentSettingsTypes.ts', 'botSettingsTypes.ts', 'teamBuiltinCatalogTypes.ts', 'llmProvider.ts',
]);

const count = (d, re) => fs.readdirSync(d).filter((f) => re.test(f)).length;
console.log(`copied: ${total}`);
console.log(`shell=${count(path.join(c, 'shell'), /\.(ts|tsx)$/)} panel=${count(path.join(c, 'panel'), /\.(ts|tsx)$/)} sidebar=${count(path.join(c, 'sidebar'), /\.(ts|tsx)$/)} editor=${count(path.join(c, 'editor'), /\.(ts|tsx)$/)} menus=${count(path.join(c, 'menus'), /\.(ts|tsx)$/)} common=${count(path.join(c, 'common'), /\.(ts|tsx)$/)} settings=${count(path.join(c, 'settings'), /\.(ts|tsx)$/)}`);
console.log(`terminalShared=${count(path.join(c, 'editor', 'terminalShared'), /\.(ts|tsx)$/)} hooks=${count(path.join(base, 'hooks'), /\.ts$/)} utils=${count(path.join(base, 'utils'), /\.ts$/)} types=${count(path.join(base, 'types'), /\.ts/)}`);
