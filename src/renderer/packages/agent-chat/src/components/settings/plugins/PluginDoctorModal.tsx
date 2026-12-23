/**
 * PluginDoctorModal — 插件诊断弹窗（基础诊断证据、可选的兼容能力提示 + 一句话结论）。
 *
 * 行为：
 *   1. 打开时向后端拉取诊断报告（清单 / 依赖服务 / 环境前置 / 激活态）
 *   2. 按严重级别分色展示，失败项附可定位的目标清单（服务键 / 命令名）
 *   3. 只读弹窗，不提供修改操作（修复动作仍在插件列表完成）
 *
 * 样式：复用 yuna 主题共享类与 --void-* 令牌，无内联样式。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../../i18n';
import { EditorThemeModal } from '../../common/editorThemeModal.styles';

/** 平台 shell 类型 */
type ShellApi = NonNullable<Window['yunaShell']>;

/** 诊断严重级别（与服务端 PluginDoctorSeverity 对应） */
export type PluginDoctorSeverityView = 'ok' | 'warn' | 'error';

/** 单项诊断结论 */
export interface PluginDoctorCheckView {
	/** 检查项标识 */
	id: 'manifest' | 'services' | 'preflight' | 'compatibility' | 'activation';
	/** 检查项标题 */
	title: string;
	/** 结论级别 */
	severity: PluginDoctorSeverityView;
	/** 说明 */
	detail: string;
	/** 关联目标（服务键 / 命令名） */
	targets?: string[];
}

/** 诊断报告视图 */
export interface PluginDoctorReportView {
	/** 插件目录 */
	installDir: string;
	/** 插件名 */
	pluginName: string;
	/** 最高级别 */
	severity: PluginDoctorSeverityView;
	/** 逐项结论 */
	checks: PluginDoctorCheckView[];
	/** 一句话结论 */
	summary: string;
}

/** 组件入参 */
export interface PluginDoctorModalProps {
	/** 平台 shell */
	shell: ShellApi | null;
	/** 目标插件安装目录（null 表示关闭） */
	installDir: string | null;
	/** 插件展示名 */
	pluginName: string;
	/** 关闭回调 */
	onClose?: () => void;
}

/** 级别 → 主题类名后缀 */
const SEVERITY_CLASS: Record<PluginDoctorSeverityView, string> = {
	ok: 'is-ok',
	warn: 'is-warn',
	error: 'is-error',
};

/** 插件诊断弹窗 */
export function PluginDoctorModal({ shell, installDir, pluginName, onClose }: PluginDoctorModalProps) {
	const { t } = useI18n();
	const [report, setReport] = useState<PluginDoctorReportView | null>(null);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState('');

	const open = installDir != null;

	// info 打开时拉取诊断报告
	useEffect(() => {
		if (!shell || !installDir) {
			return;
		}
		let cancelled = false;
		setLoading(true);
		setError('');
		setReport(null);
		void (async () => {
			try {
				const result = (await shell.invoke('plugins:doctor', { installDir })) as {
					ok?: boolean;
					error?: string;
					report?: PluginDoctorReportView;
				};
				if (cancelled) {
					return;
				}
				if (!result?.ok || !result.report) {
					setError(result?.error ?? t('settings.plugins.doctor.loadFailed'));
					return;
				}
				setReport(result.report);
			} catch (err) {
				if (!cancelled) {
					setError(err instanceof Error ? err.message : t('settings.plugins.doctor.loadFailed'));
				}
			} finally {
				if (!cancelled) {
					setLoading(false);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [installDir, shell, t]);

	/** 渲染单项结论 */
	const renderCheck = useCallback((check: PluginDoctorCheckView) => {
		return (
			<div
				key={check.id}
				className={`ref-settings-plugins-doctor-row ${SEVERITY_CLASS[check.severity]}`}
			>
				<div className="ref-settings-plugins-doctor-row-head">
					<strong className="ref-settings-plugins-doctor-row-title">{check.title}</strong>
					<span className="ref-settings-plugins-doctor-row-status">
						{t(`settings.plugins.doctor.status.${check.severity}`)}
					</span>
				</div>
				<p className="ref-settings-agent-card-desc">{check.detail}</p>
				{Array.isArray(check.targets) && check.targets.length > 0 ? (
					<div className="ref-settings-plugins-badge-row">
						{check.targets.map((target) => (
							<span key={`${check.id}:${target}`} className="ref-settings-plugins-doctor-target">
								{target}
							</span>
						))}
					</div>
				) : null}
			</div>
		);
	}, [t]);

	/** 弹窗主体 */
	const body = useMemo(() => {
		if (loading) {
			return <p className="ref-settings-proxy-hint">{t('common.loading')}</p>;
		}
		if (error) {
			return (
				<div className="ref-settings-plugins-inline-error" role="alert">
					{error}
				</div>
			);
		}
		if (!report) {
			return <p className="ref-settings-proxy-hint">{t('settings.plugins.doctor.empty')}</p>;
		}
		return (
			<div className="ref-settings-plugins-doctor">
				<p className={`ref-settings-plugins-doctor-summary ${SEVERITY_CLASS[report.severity]}`}>
					{report.summary}
				</p>
				<div className="ref-settings-plugins-doctor-list">{report.checks.map((check) => renderCheck(check))}</div>
				<div className="ref-settings-plugins-path-block">{report.installDir}</div>
			</div>
		);
	}, [error, loading, renderCheck, report, t]);

	return (
		<EditorThemeModal
			open={open}
			title={t('settings.plugins.doctor.title', { name: pluginName })}
			zIndex={12000}
			destroyOnHidden
			// info 只读诊断：不提供确认动作，关闭按钮由用户自行点击遮罩或右上角
			footer={null}
			onCancel={() => onClose?.()}
		>
			{body}
		</EditorThemeModal>
	);
}
