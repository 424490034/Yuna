/**
 * 连接状态横幅：主机未响应 / 已恢复时给出明确提示，避免把断连当成「记录不存在」
 */
import React from 'react';
import type { HostLinkState } from '../hooks/useHarnessRestartWatch';

/** 横幅 Props */
export interface HarnessLinkBannerProps {
	/** 连接状态 */
	link: HostLinkState;
}

/** 连接状态横幅（正常时不渲染） */
export const HarnessLinkBanner: React.FC<HarnessLinkBannerProps> = ({ link }) => {
	if (link === 'ok') {
		return null;
	}
	const offline = link === 'offline';
	return (
		<div className={offline ? 'harness-banner is-offline' : 'harness-banner is-recovered'} role="status">
			<span className="harness-banner-dot" aria-hidden="true" />
			<span>
				{offline
					? '主机未响应：后台引擎可能正在重启，界面数据暂时无法刷新'
					: '主机已恢复：正在重新读取全部数据'}
			</span>
		</div>
	);
};
