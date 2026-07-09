/**
 * 图片生成设置组件
 * 管理 OpenAI-compatible 图片生成 Relay 配置
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ExperimentOutlined,
  ReloadOutlined,
  SaveOutlined,
} from '@ant-design/icons';
import { Button } from 'antd';
import { Input, Password } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { Switch } from '../../../components/ui/switch';
import { Badge } from '../../../components/ui/badge';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  useImageGenerationConfig,
  useImageGenerationProviders,
  useImageGenerationSave,
  useImageGenerationStatus,
  useImageGenerationTest,
  type ImageGenerationProviderRow,
  type ImageGenerationSettingsSnapshot,
  type ImageGenerationStatusResponse,
} from '../../../apis/image-generation';

/** 默认图片模型 */
const DEFAULT_IMAGE_MODEL = 'gpt-image-2';

/** 空白配置快照 */
const EMPTY_SNAPSHOT: ImageGenerationSettingsSnapshot = {
  config: {
    primary: null,
    fallbacks: [],
    timeoutMs: null,
  },
  autoProviderFallback: false,
  defaultAgentId: 'main',
  openAiRelay: {
    enabled: false,
    baseUrl: '',
    model: DEFAULT_IMAGE_MODEL,
    apiKeyConfigured: false,
  },
};

/** 图片生成设置组件 */
export function ImageGenerationSettings() {
  const { success, error } = useMessage();
  /** 成功提示 ref */
  const successRef = useRef(success);
  successRef.current = success;
  /** 错误提示 ref */
  const errorRef = useRef(error);
  errorRef.current = error;
  const [snapshot, setSnapshot] =
    useState<ImageGenerationSettingsSnapshot>(EMPTY_SNAPSHOT);
  const [status, setStatus] = useState<ImageGenerationStatusResponse | null>(
    null,
  );
  const [providers, setProviders] = useState<ImageGenerationProviderRow[]>([]);
  const [testOutputPath, setTestOutputPath] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState(DEFAULT_IMAGE_MODEL);
  const [apiKey, setApiKey] = useState('');

  /** 配置请求 hook */
  const [configResult, configFetch] = useImageGenerationConfig();
  /** 保存请求 hook */
  const [saveResult, saveFetch] = useImageGenerationSave();
  /** 状态请求 hook */
  const [statusResult, statusFetch] = useImageGenerationStatus();
  /** Provider 请求 hook */
  const [providersResult, providersFetch] = useImageGenerationProviders();
  /** 测试请求 hook */
  const [testResult, testFetch] = useImageGenerationTest();
  /** 配置请求 ref */
  const configFetchRef = useRef(configFetch);
  configFetchRef.current = configFetch;
  /** 保存请求 ref */
  const saveFetchRef = useRef(saveFetch);
  saveFetchRef.current = saveFetch;
  /** 状态请求 ref */
  const statusFetchRef = useRef(statusFetch);
  statusFetchRef.current = statusFetch;
  /** Provider 请求 ref */
  const providersFetchRef = useRef(providersFetch);
  providersFetchRef.current = providersFetch;
  /** 测试请求 ref */
  const testFetchRef = useRef(testFetch);
  testFetchRef.current = testFetch;

  /** 是否正在加载 */
  const loading =
    configResult.loading || statusResult.loading || providersResult.loading;
  /** 是否正在保存 */
  const saving = saveResult.loading;
  /** 是否正在测试 */
  const testing = testResult.loading;
  /** API Key 配置文案 */
  const apiKeyHint = useMemo(
    () =>
      snapshot.openAiRelay.apiKeyConfigured
        ? '已保存 API Key，留空则保持不变'
        : '尚未保存 API Key',
    [snapshot.openAiRelay.apiKeyConfigured],
  );
  /** 状态徽章类型 */
  const statusVariant = useMemo(
    () => (status?.available ? 'default' : 'secondary'),
    [status?.available],
  );
  /** 当前 Provider */
  const activeProvider = useMemo(
    () =>
      providers.find((provider) => provider.selected) ?? providers[0] ?? null,
    [providers],
  );
  /** Provider 状态文案 */
  const providerHint = useMemo(() => {
    if (!activeProvider) return '未发现图片生成 Provider';
    return `${activeProvider.label} · ${activeProvider.configured ? '已配置认证' : '未配置认证'}`;
  }, [activeProvider]);
  /** 是否可运行测试 */
  const canRunTest = useMemo(
    () => Boolean(status?.available && activeProvider?.available),
    [activeProvider?.available, status?.available],
  );

  /** 应用配置快照到表单 */
  const applySnapshot = useCallback(
    (nextSnapshot: ImageGenerationSettingsSnapshot) => {
      setSnapshot(nextSnapshot);
      setEnabled(nextSnapshot.openAiRelay.enabled);
      setBaseUrl(nextSnapshot.openAiRelay.baseUrl);
      setModel(nextSnapshot.openAiRelay.model || DEFAULT_IMAGE_MODEL);
      setApiKey('');
    },
    [],
  );

  /** 加载配置与状态 */
  const loadSettings = useCallback(async () => {
    try {
      const [configResponse, statusResponse, providersResponse] =
        await Promise.all([
          configFetchRef.current({ data: {} }),
          statusFetchRef.current({ data: {} }),
          providersFetchRef.current({ data: {} }),
        ]);
      if (configResponse.data.success) {
        applySnapshot(configResponse.data.data);
      }
      if (statusResponse.data.success) {
        setStatus(statusResponse.data);
      }
      if (providersResponse.data.success) {
        setProviders(providersResponse.data.data);
      }
    } catch {
      errorRef.current('图片生成配置加载失败');
    }
  }, [applySnapshot]);

  /** 保存配置 */
  const handleSave = useCallback(async () => {
    try {
      const response = await saveFetchRef.current({
        data: {
          enabled,
          baseUrl,
          model: model.trim() || undefined,
          apiKey: apiKey.trim() || undefined,
        },
      });
      if (!response.data.success) {
        error(response.data.error || '图片生成配置保存失败');
        return;
      }
      applySnapshot(response.data.data);
      success('图片生成配置已保存');
      void loadSettings();
    } catch {
      error('图片生成配置保存失败');
    }
  }, [
    apiKey,
    applySnapshot,
    baseUrl,
    enabled,
    error,
    loadSettings,
    model,
    success,
  ]);

  /** 测试图片生成 */
  const handleTest = useCallback(async () => {
    setTestOutputPath('');
    try {
      const response = await testFetchRef.current({
        data: {
          agentId: snapshot.defaultAgentId,
          model: model.includes('/')
            ? model.trim()
            : `clawx-openai-image/${model.trim() || DEFAULT_IMAGE_MODEL}`,
        },
      });
      if (!response.data.success || !response.data.data?.success) {
        error(
          response.data.error ||
            response.data.data?.error ||
            '图片生成测试失败',
        );
        return;
      }
      const outputPath = response.data.data.result?.outputs[0]?.path || '';
      setTestOutputPath(outputPath);
      success('图片生成测试成功');
    } catch {
      error('图片生成测试失败');
    }
  }, [error, model, snapshot.defaultAgentId, success]);

  /** 关闭图片生成 */
  const handleDisable = useCallback(async () => {
    setEnabled(false);
    try {
      const response = await saveFetchRef.current({
        data: {
          enabled: false,
          baseUrl,
          model: model.trim() || undefined,
        },
      });
      if (!response.data.success) {
        error(response.data.error || '图片生成配置关闭失败');
        setEnabled(snapshot.openAiRelay.enabled);
        return;
      }
      applySnapshot(response.data.data);
      success('图片生成已关闭');
      void loadSettings();
    } catch {
      setEnabled(snapshot.openAiRelay.enabled);
      error('图片生成配置关闭失败');
    }
  }, [
    applySnapshot,
    baseUrl,
    error,
    loadSettings,
    model,
    snapshot.openAiRelay.enabled,
    success,
  ]);

  /** 启用状态变更 */
  const handleEnabledChange = useCallback(
    (value: boolean) => {
      if (!value) {
        void handleDisable();
        return;
      }
      setEnabled(true);
    },
    [handleDisable],
  );

  /** 初始化加载 */
  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  return (
    <div className="space-y-8 max-w-3xl">
      <div>
        <h2
          className="text-3xl font-serif text-foreground mb-3 font-normal tracking-tight"
          style={{
            fontFamily: 'Georgia, Cambria, "Times New Roman", Times, serif',
          }}
        >
          图片生成
        </h2>
        <p className="text-[15px] text-muted-foreground leading-relaxed">
          配置 OpenAI-compatible 图片生成 Relay，用于 OpenClaw
          工具调用生成图片。
        </p>
      </div>

      <div className="rounded-2xl border border-border/70 bg-card/60 p-6 space-y-6 shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-3">
              <h3 className="text-xl font-medium text-foreground">
                OpenAI 图片 Relay
              </h3>
              <Badge variant={statusVariant}>
                {status?.available ? '可用' : '未就绪'}
              </Badge>
            </div>
            <p className="text-[13px] text-muted-foreground">
              插件版本：{status?.pluginVersion || '未知'}
              {status?.reason ? ` · ${status.reason}` : ''}
            </p>
          </div>
          <Button
            size="small"
            onClick={() => void loadSettings()}
            disabled={loading || saving}
          >
            <ReloadOutlined style={{ fontSize: 14, marginRight: 6 }} />
            刷新
          </Button>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-xl bg-muted/40 p-4">
          <div>
            <Label className="text-[15px] font-medium text-foreground/80">
              启用图片生成 Relay
            </Label>
            <p className="mt-1 text-[13px] text-muted-foreground">
              关闭时仅停用图片生成配置，不删除已保存的 API Key。
            </p>
          </div>
          <Switch
            checked={enabled}
            onCheckedChange={handleEnabledChange}
            disabled={saving}
          />
        </div>

        <div className="space-y-5">
          <div className="rounded-xl border border-border/60 bg-background/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <Label className="text-[14px] font-medium text-foreground/80">
                  运行时 Provider
                </Label>
                <p className="mt-1 text-[13px] text-muted-foreground">
                  {providerHint}
                </p>
              </div>
              {activeProvider && (
                <Badge
                  variant={activeProvider.available ? 'default' : 'secondary'}
                >
                  {activeProvider.available ? '可测试' : '待配置'}
                </Badge>
              )}
            </div>
            {activeProvider?.models.length ? (
              <p className="mt-3 text-[12px] text-muted-foreground">
                可用模型：{activeProvider.models.join('、')}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label className="text-[14px] font-medium text-foreground/80">
              Base URL
            </Label>
            <Input
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="https://api.openai.com/v1"
              disabled={saving}
              className="h-10 rounded-xl"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-[14px] font-medium text-foreground/80">
              模型 ID
            </Label>
            <Input
              value={model}
              onChange={(event) => setModel(event.target.value)}
              placeholder={DEFAULT_IMAGE_MODEL}
              disabled={saving}
              className="h-10 rounded-xl"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-[14px] font-medium text-foreground/80">
              API Key
            </Label>
            <Password
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={apiKeyHint}
              disabled={saving}
              className="h-10 rounded-xl"
            />
            <p className="text-[12px] text-muted-foreground">{apiKeyHint}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Button
            type="primary"
            onClick={() => void handleSave()}
            disabled={saving || loading || testing}
            loading={saving}
          >
            <SaveOutlined style={{ fontSize: 14, marginRight: 6 }} />
            保存配置
          </Button>
          <Button
            onClick={() => void handleTest()}
            disabled={saving || loading || testing || !canRunTest}
            loading={testing}
          >
            {!testing && (
              <ExperimentOutlined style={{ fontSize: 14, marginRight: 6 }} />
            )}
            {testing ? '测试中...' : '测试生成'}
          </Button>
          <p className="text-[12px] text-muted-foreground">
            保存后 Gateway 可能需要重启才能加载新 provider 配置。
            {testOutputPath ? ` 测试输出：${testOutputPath}` : ''}
          </p>
        </div>
      </div>
    </div>
  );
}

export default ImageGenerationSettings;
