/**
 * 桌宠独立设置面板：形态/提示音/行为等桌宠专属配置。
 *
 * 读写链：本组件 → /ide/pet-settings/rpc → petSettingsStore
 * → 主进程推送快照到桌宠窗口即时生效。
 * 模型计价与峰谷配置归属模型设置页（models 导航「模型计价」tab）。
 */

import { GeneralPetSection } from '../general/GeneralPetSection';

/**
 * 桌宠设置面板
 */
export function PetSettingsPanel() {
	// info 当前直接复用桌宠区块（声音/行为字段组）；形态选择与看板入口在区块内演进
	return <GeneralPetSection shell={null} />;
}
