export type AgentRightSidebarView =
	| 'git'
	| 'plan'
	| 'file'
	| 'team'
	| 'browser'
	| 'agents'
	| 'ai-changes'
	| 'jobs'
	/** 会话总览标签页（环境/上下文/增量/时间线/子智能体/后台任务/插件分区） */
	| 'session'
	/** 插件右侧栏 tab（sidebar.right.tab 槽位贡献） */
	| 'plugin-tab';
