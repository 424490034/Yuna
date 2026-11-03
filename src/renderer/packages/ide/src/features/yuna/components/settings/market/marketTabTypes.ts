/**
 * market tab 通用入参类型（三个 tab 共享的基础字段）。
 */

/** tab 基础入参 */
export interface MarketPanelTabBaseProps {
	/** 平台 shell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 页头「本地安装」按钮触发信号（递增计数） */
	localInstallSignal: number;
}
