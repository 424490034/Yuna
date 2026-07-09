import { useCallback, useEffect, useMemo, useState } from 'react';
import { SoundOutlined, SwapOutlined } from '@ant-design/icons';
import { Badge } from '../../../../../openclaw/components/ui/badge';
import { Button } from '../../../../../openclaw/components/ui/button';
import { Select } from '../../../../../openclaw/components/ui/select';
import { Switch } from '../../../../../openclaw/components/ui/switch';
import { useMessage } from '../../../../../../hooks/useMessage';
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
  /** 选项文案 */
  label: string;
  /** 模型 ID */
  value: string;
};

/** 构建模型选项 */
const buildModelOptions = (models: ModelInfo[]): ModelOption[] =>
  models.map((model) => ({
    label: `${model.shortName || model.id} · ${model.provider}`,
    value: model.id,
  }));

/** 模型与语音卡片 */
export function AIKKModelVoiceCard() {
  /** 消息提示 */
  const { success, error } = useMessage();

  /** 当前模型 ID */
  const [selectedModelId, setSelectedModelId] = useState<string>('');

  /** 当前模型请求 */
  const [{ data: currentModel, loading: currentLoading }, queryCurrentModel] =
    useAIKKModelCurrent(true);

  /** 模型列表请求 */
  const [{ data: modelList, loading: listLoading }, queryModelList] =
    useAIKKModelList(true);

  /** 语音配置请求 */
  const [{ data: voiceConfig, loading: voiceLoading }, queryVoiceConfig] =
    useAIKKVoiceConfigGet(true);

  /** 切换模型请求 */
  const [{ loading: switchLoading }, switchModel] = useAIKKModelSwitch();

  /** 切换语音请求 */
  const [{ loading: toggleLoading }, toggleVoice] = useAIKKVoiceToggle();

  /** 模型选项 */
  const modelOptions = useMemo(
    () => buildModelOptions(modelList?.models ?? []),
    [modelList],
  );

  /** 是否加载中 */
  const loading = useMemo(
    () =>
      currentLoading ||
      listLoading ||
      voiceLoading ||
      switchLoading ||
      toggleLoading,
    [currentLoading, listLoading, switchLoading, toggleLoading, voiceLoading],
  );

  /** 当前模型名称 */
  const currentModelText = useMemo(() => {
    if (!currentModel?.model) {
      return currentModel?.error || '未获取';
    }
    return currentModel.model.shortName || currentModel.model.id;
  }, [currentModel]);

  /** 初始化卡片数据 */
  const refreshAll = useCallback(async () => {
    await Promise.all([
      queryCurrentModel(),
      queryModelList(),
      queryVoiceConfig(),
    ]);
  }, [queryCurrentModel, queryModelList, queryVoiceConfig]);

  /** 切换模型 */
  const handleSwitchModel = useCallback(async () => {
    if (!selectedModelId) {
      error('请选择目标模型');
      return;
    }

    const response = await switchModel({ data: { modelId: selectedModelId } });
    if (response?.data?.success) {
      success('模型已切换');
      await queryCurrentModel();
      return;
    }
    error(response?.data?.error ?? '模型切换失败');
  }, [error, queryCurrentModel, selectedModelId, success, switchModel]);

  /** 切换语音开关 */
  const handleToggleVoice = useCallback(
    async (checked: boolean) => {
      const response = await toggleVoice({ data: { enabled: checked } });
      if (response?.data?.enabled === checked) {
        success(checked ? '语音已启用' : '语音已关闭');
        await queryVoiceConfig();
        return;
      }
      error('语音状态切换失败');
    },
    [error, queryVoiceConfig, success, toggleVoice],
  );

  useEffect(() => {
    void refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-xl font-serif text-foreground font-normal tracking-tight">
          模型与语音
        </h3>
        <p className="text-[13px] text-muted-foreground mt-1">
          查看当前模型，切换 KK 使用的模型，并控制语音播报开关
        </p>
      </div>

      <div className="rounded-xl border border-border p-5 bg-muted/30 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-lg border border-border/70 bg-background/60 p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-foreground/80">
                当前模型
              </span>
              <Badge variant={currentModel?.success ? 'success' : 'secondary'}>
                {currentModelText}
              </Badge>
            </div>
            <div className="flex gap-2">
              <Select
                value={selectedModelId || undefined}
                options={modelOptions}
                onChange={(value: string): void => setSelectedModelId(value)}
                placeholder="选择目标模型"
                className="flex-1"
              />
              <Button
                variant="outline"
                size="icon"
                icon={<SwapOutlined style={{ fontSize: 15 }} />}
                onClick={(): void => void handleSwitchModel()}
                disabled={loading || !selectedModelId}
                title="切换模型"
                aria-label="切换模型"
                className="bg-background/60 border-border hover:bg-muted"
              />
            </div>
          </div>

          <div className="rounded-lg border border-border/70 bg-background/60 p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-foreground/80">
                语音播报
              </span>
              <Badge variant={voiceConfig?.enabled ? 'success' : 'secondary'}>
                {voiceConfig?.enabled ? '已启用' : '已关闭'}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <SoundOutlined />
                <span>引擎：{voiceConfig?.engine ?? '未获取'}</span>
              </div>
              <Switch
                checked={Boolean(voiceConfig?.enabled)}
                disabled={loading}
                onCheckedChange={(checked): void =>
                  void handleToggleVoice(checked)
                }
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AIKKModelVoiceCard;
