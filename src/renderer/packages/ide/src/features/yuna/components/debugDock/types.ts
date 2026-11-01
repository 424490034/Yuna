// info DAP Dock 面板内部类型：对外 props、launch/attach 表单值、会话选择与视图选择

/** Dock 面板对外 props（编辑器底栏注入当前聊天线程 id） */
export interface DebugDockPanelProps {
	/** 当前聊天线程 id（会话/断点/结果均按此过滤） */
	threadId: string;
}

/** launch / attach 配置表单值 */
export interface DapLaunchFormValues {
	/** 适配器 id */
	adapter: string;
	/** 启动程序路径 */
	program?: string;
	/** 启动参数（空白分隔） */
	args?: string;
	/** 工作目录 */
	cwd?: string;
	/** attach 进程 id */
	pid?: number;
	/** attach 端口 */
	port?: number;
	/** attach 主机 */
	host?: string;
}

/** 配置弹窗模式 */
export type DapLaunchMode = 'launch' | 'attach';

/** 配置弹窗状态 */
export interface DapLaunchDialogState {
	/** 是否可见 */
	open: boolean;
	/** 模式（launch / attach） */
	mode: DapLaunchMode;
}

/** 面板内选中的栈帧 */
export interface DapFrameSelection {
	/** 帧 id */
	frameId: number;
	/** 帧名 */
	name: string;
	/** 来源文件 */
	source?: string;
	/** 行号 */
	line?: number;
}
