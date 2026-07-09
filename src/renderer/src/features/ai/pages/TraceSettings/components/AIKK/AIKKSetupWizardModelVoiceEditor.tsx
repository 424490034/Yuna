import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../../../../openclaw/components/ui/button';
import { Label } from '../../../../../openclaw/components/ui/label';
import { Select } from '../../../../../openclaw/components/ui/select';
import { Switch } from '../../../../../openclaw/components/ui/switch';
import {
  useAIKKModelCurrent,
  useAIKKModelList,
  useAIKKModelSwitch,
  useAIKKVoiceConfigGet,
  useAIKKVoiceToggle,
} from '../../../../../../apis/ai/aiKK';
import type { ModelInfo } from '../../../../../../apis/ai/aiKK';

/** 模型选项 */
type ModelOption = {
  /** 选项名称 */
  label: string;
  /** 模型 ID */
  value: string;
};

/** 模型与语音编辑器属性 */
type AIKKSetupWizardModelVoiceEditorProps = {
  /** 当前步骤 */
  step: 'model' | 'voice';
};

/** 构建模型选项 */
const buildModelOptions = (models: ModelInfo[]): ModelOption[] =>
  models.map((model) => ({
    label: `${model.shortName || model.id} · ${model.provider}`,
    value: model.id,
  }));

/** aiKK 配置向导模型与语音编辑器 */
export function AIKKSetupWizardModelVoiceEditor({ step }: AIKKSetupWizardModelVoiceEditorProps) {
  /** 当前模型 ID */
  const [selectedModelId, setSelectedModelId] = useState<string>('');
  /** 当前模型请求 */
  const [{ data: currentModel }, queryCurrentModel] = useAIKKModelCurrent(true);
  /** 模型列表请求 */
  const [{ data: modelList }, queryModelList] = useAIKKModelList(true);
  /** 切换模型请求 */
  const [, switchModel] = useAIKKModelSwitch();
  /** 语音配置请求 */
  const [{ data: voiceConfig }, queryVoiceConfig] = useAIKKVoiceConfigGet(true);
  /** 语音切换请求 */
  const [, toggleVoice] = useAIKKVoiceToggle();

  /** 模型选项 */
  const modelOptions = useMemo(
    () => buildModelOptions(modelList?.models ?? []),
    [modelList],
  );

  /** 当前模型请求引用 */
  const queryCurrentModelRef = useRef(queryCurrentModel);
  queryCurrentModelRef.current = queryCurrentModel;
  /** 模型列表请求引用 */
  const queryModelListRef = useRef(queryModelList);
  queryModelListRef.current = queryModelList;
  /** 语音配置请求引用 */
  const queryVoiceConfigRef = useRef(queryVoiceConfig);
  queryVoiceConfigRef.current = queryVoiceConfig;

  /** 切换模型 */
  const handleSwitchModel = useCallback(async () => {
    if (!selectedModelId) {
      return;
    }
    await switchModel({ data: { modelId: selectedModelId } });
    await queryCurrentModel();
  }, [queryCurrentModel, selectedModelId, switchModel]);

  /** 切换语音 */
  const handleToggleVoice = useCallback(async (checked: boolean) => {
    await toggleVoice({ data: { enabled: checked } });
    await queryVoiceConfig();
  }, [queryVoiceConfig, toggleVoice]);

  useEffect(() => {
    void Promise.all([
      queryCurrentModelRef.current(),
      queryModelListRef.current(),
      queryVoiceConfigRef.current(),
    ]);
  }, []);

  if (step === 'voice') {
    return (
      <div className="rounded-lg border border-border/70 bg-background/60 p-4 flex items-center justify-between gap-3">
        <div className="space-y-1">
          <span className="text-[13px] font-medium text-foreground/80">语音播报</span>
          <p className="text-[12px] text-muted-foreground">引擎：{voiceConfig?.engine ?? '未获取'}</p>
        </div>
        <Switch
          checked={Boolean(voiceConfig?.enabled)}
          onCheckedChange={(checked): void => void handleToggleVoice(checked)}
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
      <div className="space-y-2">
        <Label htmlFor="wizard-model" className="text-[13px] text-foreground/80">
          当前模型：{currentModel?.model?.shortName || currentModel?.model?.id || '未获取'}
        </Label>
        <Select
          id="wizard-model"
          value={selectedModelId || undefined}
          options={modelOptions}
          onChange={(value: string): void => setSelectedModelId(value)}
          placeholder="选择目标模型"
          className="w-full"
        />
      </div>
      <Button
        variant="outline"
        onClick={(): void => void handleSwitchModel()}
        disabled={!selectedModelId}
        className="rounded-xl h-9 px-4 bg-transparent border-border hover:bg-muted"
      >
        切换模型
      </Button>
    </div>
  );
}

export default AIKKSetupWizardModelVoiceEditor;
