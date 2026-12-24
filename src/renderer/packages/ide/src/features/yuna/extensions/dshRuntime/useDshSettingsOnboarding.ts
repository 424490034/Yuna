import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import { pluginSlotRegistry, type PluginSlotRegistration } from '../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { getDshSettingsShellStore } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshSettingsShellStore';

export type DshSettingsOnboardingStep = {
	/** 官方 settings.onboarding 条目使用的稳定步骤 id。 */
	id: string;
	/** 保留注册项，供宿主后续传递 Factory 与其声明面。 */
	registration: PluginSlotRegistration;
};

export type DshSettingsOnboardingController = {
	/** 当前唯一挂载的步骤；未激活或无注册项时为 null。 */
	activeStep: DshSettingsOnboardingStep | null;
	/** 当前步骤是否由 launcher 显式请求。 */
	explicit: boolean;
	/** 请求一个明确步骤；先关闭设置面板，再让步骤接管界面。 */
	openOnboarding: (id: string) => void;
	/** 完成当前步骤，随后等待下一次自动选择或显式请求。 */
	complete: () => void;
	/** 跳转到设置分区；公开 store 的打开态由设置桥接收敛。 */
	openSection: (id: string) => void;
};

type UseDshSettingsOnboardingParams = {
	/** 主会话已进入 ready 且没有当前会话或已确认当前会话为空。 */
	onboardingActive: boolean;
	setSettingsPageOpen: Dispatch<SetStateAction<boolean>>;
};

function onboardingIdOf(registration: PluginSlotRegistration): string | null {
	const id = registration.entryId ?? registration.cellKey ?? registration.options?.id;
	return typeof id === 'string' && id.length > 0 ? id : null;
}

export function useDshSettingsOnboarding(params: UseDshSettingsOnboardingParams): DshSettingsOnboardingController {
	const { onboardingActive, setSettingsPageOpen } = params;
	const version = useSyncExternalStore(
		pluginSlotRegistry.subscribe,
		pluginSlotRegistry.getVersion,
		pluginSlotRegistry.getVersion,
	);
	const [requestedOnboarding, setRequestedOnboarding] = useState<string | null>(null);
	const [completedOnboarding, setCompletedOnboarding] = useState<ReadonlySet<string>>(() => new Set());

	const steps = useMemo(() => {
		void version;
		const projected: DshSettingsOnboardingStep[] = [];
		for (const registration of pluginSlotRegistry.list('settings.onboarding')) {
			const id = onboardingIdOf(registration);
			if (id !== null) {
				projected.push({ id, registration });
			}
		}
		return projected;
	}, [version]);

	const requestedStep = requestedOnboarding === null
		? undefined
		: steps.find((step) => step.id === requestedOnboarding);
	const automaticStep = onboardingActive
		? steps.find((step) => !completedOnboarding.has(step.id))
		: undefined;
	// 官方请求语义：显式请求期间即使 id 尚无注册项，也不回落到自动步骤。
	const activeStep = requestedOnboarding === null
		? (automaticStep ?? null)
		: (requestedStep ?? null);
	const explicit = requestedOnboarding !== null;

	useEffect(() => {
		if (onboardingActive) {
			return;
		}
		setCompletedOnboarding((previous) => (previous.size === 0 ? previous : new Set()));
	}, [onboardingActive]);

	const activeStepSeen = useRef<DshSettingsOnboardingStep | null>(activeStep);
	// 官方语义：出现一个 onboarding 步骤时收起宿主设置面板和公开 store。
	// 步骤自身拥有可见表面、焦点和模态边界，宿主不绘制外层遮罩。
	useEffect(() => {
		const appeared = activeStepSeen.current === null && activeStep !== null;
		activeStepSeen.current = activeStep;
		if (appeared) {
			setSettingsPageOpen(false);
			getDshSettingsShellStore().create().actions.close();
		}
	}, [activeStep, setSettingsPageOpen]);

	const openOnboarding = useCallback((id: string) => {
		getDshSettingsShellStore().create().actions.close();
		setSettingsPageOpen(false);
		setRequestedOnboarding(id);
	}, [setSettingsPageOpen]);

	const complete = useCallback(() => {
		const id = activeStep?.id;
		if (id === undefined) {
			return;
		}
		setRequestedOnboarding(null);
		setCompletedOnboarding((previous) => {
			if (previous.has(id)) {
				return previous;
			}
			return new Set([...previous, id]);
		});
	}, [activeStep]);

	const openSection = useCallback((id: string) => {
		getDshSettingsShellStore().create().actions.openSection(id);
	}, []);

	return useMemo(
		() => ({ activeStep, explicit, openOnboarding, complete, openSection }),
		[activeStep, explicit, openOnboarding, complete, openSection],
	);
}
