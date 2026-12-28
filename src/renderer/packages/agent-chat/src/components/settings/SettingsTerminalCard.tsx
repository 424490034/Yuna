/**
 * 终端设置卡：作为「执行与安全」页的一张独立卡片。
 * 承载终端会话空闲回收分钟数（无订阅者会话的回收阈值；0 = 关闭）。
 * 走 settings:terminalGet/Set（主进程 IdeYunaSettingsStore 快照，主进程空闲回收扫描读取同一份）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { VoidSelect } from '../common/VoidSelect';

type TerminalSettings = { idleReapMinutes: number };

type Shell = NonNullable<Window['yunaShell']>;

/** 取全局 IDE shell 通道（主进程 invoke） */
function getShell(): Shell | null {
	return (window as Window & { yunaShell?: Shell }).yunaShell ?? null;
}

/** 空闲回收档位（分钟；0 = 关闭；缺省 10） */
const IDLE_REAP_OPTIONS = [0, 5, 10, 30, 60];

/** 终端设置卡组件 */
export function SettingsTerminalCard() {
	const { t } = useI18n();
	const [minutes, setMinutes] = useState<number | null>(null);

	// 挂载时读取主进程设置（失败保持 null → 控件按缺省档展示）
	useEffect(() => {
		let cancelled = false;
		const shell = getShell();
		void (async () => {
			try {
				const res = (await shell?.invoke('settings:terminalGet', {})) as
					| { ok?: boolean; terminal?: TerminalSettings }
					| undefined;
				if (!cancelled && res?.ok && res.terminal) {
					setMinutes(res.terminal.idleReapMinutes);
				}
			} catch {
				/* 读取失败保持缺省档展示 */
			}
		})();
		return () => {
			cancelled = true;
		};
	}, []);

	// info 其他窗口写入终端设置后广播刷新本窗卡片，避免显示旧回收档位
	useEffect(() => {
		const subscribe = window.yunaShell?.subscribeSettingsChanged;
		if (!subscribe) {
			return undefined;
		}
		return subscribe((payload) => {
			if (!payload || typeof payload !== 'object' || payload.path !== 'terminal') {
				return;
			}
			void (async () => {
				try {
					const res = (await window.yunaShell?.invoke('settings:terminalGet', {})) as
						| { ok?: boolean; terminal?: TerminalSettings }
						| undefined;
					if (res?.ok && res.terminal) {
						setMinutes(res.terminal.idleReapMinutes);
					}
				} catch {
					/* 读取失败保留当前显示 */
				}
			})();
		});
	}, []);

	/** 更新空闲回收档位并立即持久化 */
	const handleChange = useCallback((value: string) => {
		const next = Number.parseInt(value, 10);
		if (!Number.isFinite(next) || next < 0) {
			return;
		}
		setMinutes(next);
		void getShell()
			?.invoke('settings:terminalSet', { terminal: { idleReapMinutes: next } })
			.catch(() => undefined);
	}, []);

	// 选项表：当前值不在预设档时补进选项（保证回选）
	const options = useMemo(() => {
		const list =
			minutes !== null && !IDLE_REAP_OPTIONS.includes(minutes)
				? [...IDLE_REAP_OPTIONS, minutes].sort((a, b) => a - b)
				: IDLE_REAP_OPTIONS;
		return list.map((m) => ({
			value: String(m),
			label:
				m === 0
					? t('settings.terminal.idleReapOff')
					: t('settings.terminal.idleReapMinutes', { m }),
		}));
	}, [minutes, t]);

	return (
		<div className="ref-settings-agent-card" data-testid="settings-terminal-card">
			<div className="ref-settings-agent-card-title">{t('settings.terminal.idleReapTitle')}</div>
			<p className="ref-settings-agent-card-desc">{t('settings.terminal.idleReapDesc')}</p>
			<div className="ref-settings-git-field">
				<label className="ref-settings-git-label" htmlFor="terminal-idle-reap">
					{t('settings.terminal.idleReapLabel')}
				</label>
				<VoidSelect
					id="terminal-idle-reap"
					value={String(minutes ?? 10)}
					onChange={handleChange}
					options={options}
					ariaLabel={t('settings.terminal.idleReapLabel')}
				/>
			</div>
		</div>
	);
}
