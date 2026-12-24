// info 网关配置弹窗表单状态（来源切换、内置供应商/模型、已配置网关/模型）

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  readCliGatewaySource,
  type CliGatewaySource,
} from '../../../../vendor/shared/types/codeCli';
import {
  collectGatewayModelOptions,
  findGatewayModelOption,
} from '../gatewayOptions';
import { useGatewayConfigSubmit } from './useGatewayConfigSubmit';
import { localLlmApi } from '../../../../../../ide/src/features/localLlm/apis/localLlmApi';
import type { GatewayConfigDialogProps } from './gatewayConfig.types';

// info 网关配置弹窗表单 hook
export function useGatewayConfigForm({
  open,
  onClose,
  providers,
  providerConfig,
  models,
  modelFilter,
  gateways,
  onSubmit,
}: Pick<
  GatewayConfigDialogProps,
  | 'open'
  | 'onClose'
  | 'providers'
  | 'providerConfig'
  | 'models'
  | 'modelFilter'
  | 'gateways'
  | 'onSubmit'
>) {
  const [source, setSource] = useState<CliGatewaySource>('builtin');
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  const [selectedGatewayId, setSelectedGatewayId] = useState<string | null>(null);
  const [selectedGatewayModelId, setSelectedGatewayModelId] = useState<string | null>(null);
  const [supportsImage, setSupportsImage] = useState(false);
  const [maxContext, setMaxContext] = useState(false);
  const [parameters, setParameters] = useState('');
  const providerConfigRef = useRef(providerConfig);
  providerConfigRef.current = providerConfig;
  // info 提交状态与校验错误
  const { submitting, configError, clearError, submit } = useGatewayConfigSubmit({
    models,
    gateways,
    onSubmit,
    onClose,
  });

  // info 弹窗打开时初始化表单
  useEffect(() => {
    if (!open) return;
    const latestConfig = providerConfigRef.current;
    const config = latestConfig?.config;
    const savedSource = readCliGatewaySource(config);
    setSource(savedSource);
    if (savedSource === 'configured') {
      setSelectedGatewayId(typeof config?.gatewayId === 'string' ? config.gatewayId : null);
      // info 恢复为地址型选项值（providerId:modelId），与下拉 value 口径一致
      setSelectedGatewayModelId(
        typeof config?.gatewayModelId === 'string' &&
          typeof config?.gatewayModelProviderId === 'string'
          ? `${config.gatewayModelProviderId}:${config.gatewayModelId}`
          : typeof config?.gatewayModelId === 'string'
            ? config.gatewayModelId
            : null,
      );
      setSelectedProviderId(null);
      setSelectedModelId(null);
    } else {
      setSelectedProviderId(
        typeof config?.gatewayProviderId === 'string' ? config.gatewayProviderId : null,
      );
      setSelectedModelId(latestConfig?.modelId ?? null);
      setSelectedGatewayId(null);
      setSelectedGatewayModelId(null);
    }
    setSupportsImage(latestConfig?.supportsImage ?? false);
    setMaxContext(latestConfig?.maxContext === true);
    setParameters(latestConfig?.parameters ?? '');
    clearError();
  }, [open, clearError]);

  // info 已配置网关：当前选中的网关
  const selectedGateway = useMemo(
    () => gateways.find((gateway) => gateway.id === selectedGatewayId) ?? null,
    [gateways, selectedGatewayId],
  );
  // info 已配置网关模型选项
  // 本地模型目录（用于在网关模型下拉追加 local-llm: 本地模型选项）
  const [localModels, setLocalModels] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    localLlmApi.adventureModels().then((list) => {
      if (alive) setLocalModels(list.map((m) => ({ id: m.id, name: m.name })));
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [open]);
  const gatewayModelOptions = useMemo(
    () => (selectedGateway ? collectGatewayModelOptions(selectedGateway, localModels) : []),
    [selectedGateway, localModels],
  );

  // info 已配置模式：网关列表到达后补齐默认选择（已有选择时保留，便于提示已停止）
  useEffect(() => {
    if (!open || source !== 'configured' || selectedGateway || selectedGatewayId) {
      return;
    }
    const first = gateways[0];
    if (!first) return;
    setSelectedGatewayId(first.id);
    setSelectedGatewayModelId(collectGatewayModelOptions(first)[0]?.value ?? null);
  }, [open, source, gateways, selectedGateway, selectedGatewayId]);

  // info 已配置模式：网关切换后补齐默认模型
  useEffect(() => {
    if (!open || source !== 'configured' || !selectedGateway) return;
    if (findGatewayModelOption(gatewayModelOptions, selectedGatewayModelId)) return;
    setSelectedGatewayModelId(gatewayModelOptions[0]?.value ?? null);
  }, [open, source, selectedGateway, gatewayModelOptions, selectedGatewayModelId]);

  // info 内置网关：底层供应商选项
  const providerOptions = useMemo(
    () => providers.map((provider) => ({ label: provider.label, value: provider.id })),
    [providers],
  );
  // info 内置网关：当前供应商可选模型
  const modelOptions = useMemo(() => {
    if (!selectedProviderId) return [];
    return models
      .filter(modelFilter(selectedProviderId))
      .map((model) => ({ label: model.name, value: model.id }));
  }, [models, modelFilter, selectedProviderId]);
  // info 已配置网关下拉选项
  const gatewayOptions = useMemo(
    () => gateways.map((gateway) => ({ label: gateway.name, value: gateway.id })),
    [gateways],
  );

  // info 切换网关来源
  const handleSourceChange = (next: CliGatewaySource) => {
    setSource(next);
    clearError();
  };

  // info 切换底层供应商时重置已选模型
  const handleProviderChange = (providerId: string) => {
    setSelectedProviderId(providerId);
    setSelectedModelId(null);
    clearError();
  };

  // info 切换已配置网关时重置已选模型
  const handleGatewayChange = (gatewayId: string) => {
    setSelectedGatewayId(gatewayId);
    const gateway = gateways.find((item) => item.id === gatewayId);
    setSelectedGatewayModelId(
      gateway ? collectGatewayModelOptions(gateway)[0]?.modelId ?? null : null,
    );
    clearError();
  };

  // info 提交表单（委托提交 hook 组装入参）
  const handleSubmit = () =>
    submit({
      source,
      selectedProviderId,
      selectedModelId,
      selectedGatewayId,
      selectedGatewayModelId,
      gatewayModelOptions,
      supportsImage,
      maxContext,
      parameters,
    });

  return {
    source,
    handleSourceChange,
    providerOptions,
    selectedProviderId,
    handleProviderChange,
    modelOptions,
    selectedModelId,
    handleModelChange: (value: string) => {
      setSelectedModelId(value);
      clearError();
    },
    gatewayOptions,
    selectedGatewayId,
    handleGatewayChange,
    gatewayModelOptions,
    selectedGatewayModelId,
    handleGatewayModelChange: (value: string) => {
      setSelectedGatewayModelId(value);
      clearError();
    },
    stoppedSelection: !selectedGateway && !!selectedGatewayId,
    configError,
    submitting,
    supportsImage,
    maxContext,
    parameters,
    setSupportsImage,
    setMaxContext,
    setParameters,
    handleSubmit,
    clearError,
  };
}
