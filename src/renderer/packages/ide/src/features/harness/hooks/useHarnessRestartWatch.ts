/**
 * 宿主重启与断连感知：轮询 GET state，masterId 变化即判定重启并触发全局重拉。
 * 断连时界面显示「主机未响应」而非「记录不存在」，恢复后自动恢复。
 */
import { useEffect, useRef, useState } from 'react';
import { useSuperAgentPoll } from './useSuperAgentPoll';
import { bumpSuperAgentEpoch } from './refreshEpoch';

/** 断连状态：已连接 / 主机未响应 / 已恢复 */
export type HostLinkState = 'ok' | 'offline' | 'recovered';

/** 感知结果 */
export interface HostWatchState {
	/** 连接状态 */
	link: HostLinkState;
	/** 累计观察到的重启次数（服务端计数） */
	restarts: number;
}

/**
 * 观察宿主实例变化与连接状态。
 * @returns 观察结果
 */
export function useHarnessRestartWatch(): HostWatchState {
	const { data, error } = useSuperAgentPoll('GET state');
	/** 上次看到的实例 id */
	const masterIdRef = useRef<string | undefined>(undefined);
	/** 是否曾断连 */
	const wasOfflineRef = useRef(false);
	const [link, setLink] = useState<HostLinkState>('ok');

	/** 实例 id 变化 → 全局重拉 */
	useEffect(() => {
		const masterId = data?.masterId;
		if (!masterId) {
			return;
		}
		const previous = masterIdRef.current;
		masterIdRef.current = masterId;
		if (previous && previous !== masterId) {
			bumpSuperAgentEpoch();
		}
	}, [data?.masterId]);

	/** 连接状态迁移：断开标记 offline，恢复后标记 recovered 并重拉 */
	useEffect(() => {
		if (error?.kind === 'unreachable') {
			wasOfflineRef.current = true;
			setLink('offline');
			return;
		}
		if (!error && wasOfflineRef.current) {
			wasOfflineRef.current = false;
			setLink('recovered');
			bumpSuperAgentEpoch();
			return;
		}
		if (!error) {
			setLink('ok');
		}
	}, [error]);

	return { link, restarts: data?.restarts ?? 0 };
}
