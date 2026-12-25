// info 知识库召回/回写设置 API（平铺 knowledge.* 键）
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

// info 回写策略
export type KnowledgeWritebackPolicy = 'conservative' | 'proactive';
// info 回写模型模式
export type KnowledgeWritebackModelMode = 'base-first' | 'session-only';

// info 设置视图
export interface KnowledgeSettingsView {
  recall: {
    autoRecallLimit: number;
    autoRecallMinScore: number;
    recallMaxChars: number;
  };
  writeback: {
    writebackPolicy: KnowledgeWritebackPolicy;
    writebackModelMode: KnowledgeWritebackModelMode;
  };
}

// info 设置更新补丁（仅提供的字段生效）
export interface KnowledgeSettingsPatch {
  autoRecallLimit?: number;
  autoRecallMinScore?: number;
  recallMaxChars?: number;
  writebackPolicy?: KnowledgeWritebackPolicy;
  writebackModelMode?: KnowledgeWritebackModelMode;
}

/** 读取/更新知识库设置（settings 缺省仅读取） */
export const useKnowledgeSettings = () =>
  useRequest<KnowledgeSettingsView, { settings?: KnowledgeSettingsPatch }>(
    { url: NodeIPCServerUrl.AIKnowledgeSettings, method: 'post' },
    { manual: true },
  );
