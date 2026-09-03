# Async 迁移 — 精确清单重建复制（防污染）
$ErrorActionPreference = 'Stop'
$src = 'd:\code\Async\src'
$base = 'd:\code\me\yuan-platform\src\renderer\packages\ide\src\features\async'
$c = "$base\components"

foreach ($g in @('shell','panel','sidebar','editor','menus','common','settings')) {
  New-Item -ItemType Directory -Force -Path "$c\$g" | Out-Null
}

# shell = app/ 全部非 test + 根级 4 件
Get-ChildItem "$src\app" -Filter '*.ts*' | Where-Object { $_.Name -notlike '*.test.*' } | ForEach-Object { Copy-Item $_.FullName "$c\shell\$($_.Name)" }
foreach ($f in @('AppMenubar.tsx','AppContext.tsx','ComposerActionsContext.tsx','AppErrorBoundary.tsx')) { Copy-Item "$src\$f" "$c\shell\$f" }

# panel
foreach ($f in @('AgentChatPanel.tsx','AgentSessionPanel.tsx','ChatMarkdown.tsx','ChatComposer.tsx','ComposerRichInput.tsx','UserMessageRich.tsx','AgentReviewPanel.tsx','AgentFileChanges.tsx','AgentBottomTodoPanel.tsx','AgentActivityGroup.tsx','AgentPreflightShell.tsx','PreflightThinkingItem.tsx','AgentCommandCard.tsx','AgentCommandPermissionDropdown.tsx','AgentDiffCard.tsx','AgentStreamingFenceCard.tsx','AgentEditCard.tsx','AgentResultCard.tsx','ComposerThoughtBlock.tsx','ComposerContextMeter.tsx','ComposerGitBranchRow.tsx','PlanReviewPanel.tsx','TeamPlanReviewPanel.tsx','TeamPlanRevisionCard.tsx','TeamRoleWorkflowPanel.tsx','TeamExpertCard.tsx','TeamSessionView.tsx','TeamWorkflowTimelineCard.tsx','ToolApprovalCard.tsx','PlanQuestionDialog.tsx','UserInputRequestDialog.tsx','SkillScopeDialog.tsx','RuleWizardDialog.tsx','SubagentScopeDialog.tsx','AgentMistakeLimitDialog.tsx','SlashCommandsHelpPop.tsx')) { Copy-Item "$src\$f" "$c\panel\$f" }

# sidebar
foreach ($f in @('AgentLeftSidebar.tsx','AgentRightSidebar.tsx','EditorLeftSidebar.tsx','WorkspaceExplorer.tsx','AgentFilePreviewPanel.tsx','OpenWorkspaceModal.tsx')) { Copy-Item "$src\$f" "$c\sidebar\$f" }

# editor
foreach ($f in @('EditorMainPanel.tsx','EditorTabBar.tsx','EditorFileBreadcrumb.tsx','EditorSettingsPanel.tsx','PtyTerminalView.tsx','DrawerPtyTerminal.tsx')) { Copy-Item "$src\$f" "$c\editor\$f" }

# menus
foreach ($f in @('MenubarFileMenu.tsx','MenubarWindowMenu.tsx','ComposerAtMenu.tsx','ComposerPlusMenu.tsx','ComposerSkillMenu.tsx','ComposerSlashMenu.tsx','GitBranchPickerDropdown.tsx','ModelPickerDropdown.tsx')) { Copy-Item "$src\$f" "$c\menus\$f" }

# common
foreach ($f in @('BrandLogo.tsx','AboutDialog.tsx','quickOpenPalette.tsx','devProfiler.tsx','VoidSelect.tsx','gitBadge.tsx','icons.tsx','fileTypeIcons.tsx','AnimatedHeightReveal.tsx','TeamRoleAvatar.tsx','GitScmVirtualLists.tsx')) { Copy-Item "$src\$f" "$c\common\$f" }

# settings
foreach ($f in @('SettingsPage.tsx','SettingsAgentPanel.tsx','SettingsAgentBehaviorPanel.tsx','SettingsIndexingPanel.tsx','SettingsMcpPanel.tsx','SettingsAppearancePanel.tsx','SettingsUsageStatsPanel.tsx','SettingsAutoUpdatePanel.tsx','SettingsTeamPanel.tsx','SettingsBotsPanel.tsx','SettingsBrowserPanel.tsx','SettingsPluginsPanel.tsx','SettingsBrowserFingerprintEditor.tsx','SettingsMcpJsonEditor.tsx')) { Copy-Item "$src\$f" "$c\settings\$f" }

# terminalShared（精确清单）
foreach ($f in @('terminalSettings.ts','terminalRuntime.ts','terminalHotkeyDispatch.ts','terminalHotkeyXtermInstall.ts','terminalHotkeyDefaults.ts','terminalHotkeyMatcher.ts','terminalHotkeyPlatform.ts','terminalHotkeyUtil.ts','terminalNoticeToast.tsx','terminalNoticeToast.ts')) { $p = "$src\terminalWindow\$f"; if (Test-Path $p) { Copy-Item $p "$c\editor\terminalShared\$f" } }

# hooks（源目录纯净，robocopy 非 test）
robocopy "$src\hooks" "$base\hooks" /E /NFL /NDL /NJH /NJS /NC /NS /XF '*.test.*' | Out-Null

# utils（显式清单）
foreach ($f in @('streamingStore.ts','liveAgentBlocks.ts','streamInflightSnapshot.ts','composerSegments.ts','composerAtMention.ts','composerRichDom.ts','composerSlashCommands.ts','composerSkillInvocations.ts','messageParts.ts','agentChatSegments.ts','agentStructuredMessage.ts','planParser.ts','planDraft.ts','planExecutedKey.ts','agentFileChangesCompute.ts','agentFileChangesFromGit.ts','agentFileChangesPersist.ts','agentFilePreviewDiff.ts','agentFilePreviewShiki.ts','agentResultMonaco.ts','contextMeterFormat.ts','workspaceRootKey.ts','workspaceUri.ts','appDiffUtils.ts','threadReloadSkip.ts','gitAvailability.ts','gitRemoteUrl.ts','modelCatalog.ts','providerIdentitySettings.ts','agentSegmentDebug.ts','agentTurnFocus.ts','preflightSplit.ts','subAgentChatProjection.ts','teamChatTimeline.ts','teamWorkflowItems.ts','teamWorkflowText.ts','teamModelValidation.ts','teamPresetCatalog.ts','teamAvatarSeed.ts','teamRoleAvatarUrls.ts','autoReplyLanguageRule.ts','monacoSetup.ts','monacoEnvironment.ts','colorMode.ts','useAppColorScheme.ts','useDomColorScheme.ts','initialWindowTheme.ts','appearanceSettings.ts','editorInlineDiff.ts','editorMarkdownView.ts','tabCloseDebug.ts','bootSplash.ts','anchorPopoverLayout.ts','caretRectSnapshot.ts','pretextLayout.ts','textareaCaretCoords.ts','browserFingerprintPresets.ts','browserFingerprintStealth.ts','browserSidebarConfig.ts','browserHookScript.ts')) { Copy-Item "$src\$f" "$base\utils\$f" }

# types（显式清单，排除手写 settingsNav/anthropicBeta）
foreach ($f in @('threadTypes.ts','ipcTypes.ts','agentSessionTypes.ts','mcpTypes.ts','pluginRuntimeTypes.ts','pluginMarketplaceTypes.ts','slashExecutableTypes.ts','shellPermissionMode.ts','agentSettingsTypes.ts','botSettingsTypes.ts','teamBuiltinCatalogTypes.ts','llmProvider.ts')) { Copy-Item "$src\$f" "$base\types\$f" }

Write-Host 'rebuilt:'
foreach ($g in @('shell','panel','sidebar','editor','menus','common','settings')) { "  $g = $((Get-ChildItem "$c\$g" -Filter '*.ts*').Count)" }
"  terminalShared = $((Get-ChildItem "$c\editor\terminalShared").Count)"
"  hooks = $((Get-ChildItem "$base\hooks" -Filter '*.ts*').Count)"
"  utils = $((Get-ChildItem "$base\utils" -Filter '*.ts').Count)"
"  types = $((Get-ChildItem "$base\types" -Filter '*.ts*').Count)"
