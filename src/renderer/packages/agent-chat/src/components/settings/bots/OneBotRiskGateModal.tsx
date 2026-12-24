// info OneBot 风险确认弹框（设置页统一弹层壳）：明示第三方协议风险与封号警示，确认后放行进阶配置
// info 确认动作在本组件内调用 OnebotRiskAcknowledge（loading 强制），成功后经 onOk 回调面板刷新状态
import { useCallback } from 'react';
import { SettingsOverlayModal } from '../SettingsOverlayShells';
import { useRequest } from '../../../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../../../vendor/renderer/packages/ide/src/consts/request';
import type { TFunction } from '../../../i18n';

/** 风险确认写入请求体（后端契约：acknowledged 布尔） */
type OneBotRiskAckBody = {
	/** 是否已知晓并接受风险 */
	acknowledged: boolean;
};

/** 风险确认接口响应负载（state / acknowledge 同形） */
type OneBotRiskStateResp = {
	/** 请求是否成功 */
	success?: boolean;
	/** 当前持久化门槛状态 */
	riskAcknowledged?: boolean;
};

/** 弹窗入参 */
type OneBotRiskGateModalProps = {
	/** 是否打开 */
	open: boolean;
	/** 翻译函数 */
	t: TFunction;
	/** 确认成功回调（面板刷新门槛状态并关闭弹框） */
	onOk: () => void;
	/** 取消/关闭回调 */
	onCancel: () => void;
};

/**
 * OneBot 风险确认弹框：确认按钮触发 acknowledge 请求，loading 期间不可重复提交
 */
export function OneBotRiskGateModal({ open, t, onOk, onCancel }: OneBotRiskGateModalProps) {
	// info 风险确认写入请求（手动触发；失败时全局拦截器提示，弹框保持开启可重试）
	const [{ loading }, fetchAcknowledge] = useRequest<OneBotRiskStateResp, OneBotRiskAckBody>(
		{ url: NodeIPCServerUrl.OnebotRiskAcknowledge, method: 'post' },
		{ manual: true },
	);

	// info 确认按钮：写入 acknowledged=true，成功后回调面板（失败保持弹框开启）
	const handleOk = useCallback(() => {
		void (async () => {
			try {
				await fetchAcknowledge({ data: { acknowledged: true } });
				onOk();
			} catch {
				// info 写入失败静默：弹框保持开启，用户可重试
			}
		})();
	}, [fetchAcknowledge, onOk]);

	// info 确认写入进行中拦截关闭：Esc / 遮罩 / 取消均不生效，避免请求中途丢弃
	const handleRequestClose = useCallback(() => {
		if (loading) {
			return;
		}
		onCancel();
	}, [loading, onCancel]);

	return (
		<SettingsOverlayModal
			open={open}
			title={t('settings.bots.onebot.riskTitle')}
			onClose={handleRequestClose}
			onOk={handleOk}
			okText={t('settings.bots.onebot.riskAccept')}
			cancelText={t('common.cancel')}
			confirmLoading={loading}
			cancelButtonProps={{ disabled: loading }}
			width={620}
			zIndex={2500}
		>
			<div className="ref-settings-bot-tip">
				{t('settings.bots.onebot.riskBody')}
			</div>
		</SettingsOverlayModal>
	);
}
