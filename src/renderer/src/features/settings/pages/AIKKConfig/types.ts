import type {
  PersonalityPreset,
  PersonalityConfig,
  AIKKConfig as BackendAIKKConfig,
  PersonalityOption as BackendPersonalityOption,
  WriteResult as BackendWriteResult,
} from '../../../../../../main/utils/nodeServer/types/ai/aikkTypes';

/** 导出后端类型供使用 */
export type { PersonalityPreset, PersonalityConfig };

/** aiKK 配置类型（与后端保持一致） */
export type AIKKConfig = BackendAIKKConfig;

/** 性格选项类型 */
export type PersonalityOption = BackendPersonalityOption;

/** 写入结果类型 */
export type WriteResult = BackendWriteResult;
