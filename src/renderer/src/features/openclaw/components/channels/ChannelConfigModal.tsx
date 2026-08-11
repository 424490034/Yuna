/**
 * 渠道配置弹框组件
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import {
  LoadingOutlined,
  QrcodeOutlined,
  ExportOutlined,
  BookOutlined,
  EyeOutlined,
  EyeInvisibleOutlined,
  CheckOutlined,
  ExclamationCircleOutlined,
  CheckCircleOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { Modal } from '../../../../components/Modal';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Separator } from '../ui/separator';
import { Badge } from '../ui/badge';
import { useChannelsStore } from '../../stores/channels';
import {
  useChannelForm,
  useChannelFormUpdate,
  useChannelFormSave,
  useChannelCredentialsValidate,
  useChannelCancel,
  useChannelStart,
  useChannelAdd,
} from '../../apis/channel';
import { subscribeHostEvent } from '../../lib/host-events';
import { cn } from '../../lib/utils';
import {
  CHANNEL_ICONS,
  CHANNEL_NAMES,
  CHANNEL_META,
  getPrimaryChannels,
  type ChannelType,
  type ChannelMeta,
  type ChannelConfigField,
} from '../../types/channel';
import {
  buildQrChannelEventName,
  usesPluginManagedQrAccounts,
} from '../../lib/channel-alias';
import { useMessage } from '../../../../hooks/useMessage';
import telegramIcon from '../../assets/channels/telegram.svg';
import discordIcon from '../../assets/channels/discord.svg';
import whatsappIcon from '../../assets/channels/whatsapp.svg';
import wechatIcon from '../../assets/channels/wechat.svg';
import dingtalkIcon from '../../assets/channels/dingtalk.svg';
import feishuIcon from '../../assets/channels/feishu.svg';
import wecomIcon from '../../assets/channels/wecom.svg';
import qqIcon from '../../assets/channels/qq.svg';
import { InputRef } from 'antd';

interface ChannelConfigModalProps {
  open: boolean;
  initialSelectedType?: ChannelType | null;
  configuredTypes?: string[];
  showChannelName?: boolean;
  allowExistingConfig?: boolean;
  allowEditAccountId?: boolean;
  existingAccountIds?: string[];
  initialConfigValues?: Record<string, string>;
  agentId?: string;
  accountId?: string;
  onClose: () => void;
  onChannelSaved?: (channelType: ChannelType) => void | Promise<void>;
}

const inputClasses =
  'h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40';
const labelClasses = 'text-[14px] text-foreground/80 font-bold';
const outlineButtonClasses =
  'h-9 text-[13px] font-medium rounded-full px-4 border-border bg-transparent hover:bg-muted shadow-none text-foreground/80 hover:text-foreground';
const primaryButtonClasses =
  'h-9 text-[13px] font-medium rounded-full px-4 shadow-none';

export function ChannelConfigModal({
  open,
  initialSelectedType = null,
  configuredTypes = [],
  showChannelName = true,
  allowExistingConfig = true,
  allowEditAccountId = false,
  existingAccountIds = [],
  initialConfigValues,
  agentId,
  accountId,
  onClose,
  onChannelSaved,
}: ChannelConfigModalProps) {
  const { success, error, warning } = useMessage();
  /* 消息函数 ref（避免 useEffect 依赖不稳定引用） */
  const successRef = useRef(success);
  successRef.current = success;
  const errorRef = useRef(error);
  errorRef.current = error;
  const warningRef = useRef(warning);
  warningRef.current = warning;
  const { channels, fetchChannels } = useChannelsStore();
  /* 添加渠道 hook */
  const [, channelAddFetch] = useChannelAdd();
  /* channelAddFetch 的 ref */
  const channelAddFetchRef = useRef(channelAddFetch);
  channelAddFetchRef.current = channelAddFetch;

  /* 渠道表单查询 hook（获取已有配置值） */
  const [, channelFormFetch] = useChannelForm();
  /* 渠道表单更新 hook（如 WhatsApp 保存 enabled） */
  const [, channelFormUpdateFetch] = useChannelFormUpdate();
  /* 渠道配置保存 hook */
  const [, channelFormSaveFetch] = useChannelFormSave();
  /* 渠道凭证验证 hook */
  const [, channelCredentialsValidateFetch] = useChannelCredentialsValidate();
  /* 渠道取消操作 hook */
  const [, channelCancelFetch] = useChannelCancel();
  /* 渠道启动 hook */
  const [, channelStartFetch] = useChannelStart();

  /* 各 hook fetch 函数的 ref，避免 useEffect 依赖问题 */
  const channelFormFetchRef = useRef(channelFormFetch);
  const channelFormUpdateFetchRef = useRef(channelFormUpdateFetch);
  const channelFormSaveFetchRef = useRef(channelFormSaveFetch);
  const channelCredentialsValidateFetchRef = useRef(
    channelCredentialsValidateFetch,
  );
  const channelCancelFetchRef = useRef(channelCancelFetch);
  const channelStartFetchRef = useRef(channelStartFetch);

  /* 同步 fetch 函数引用 */
  useEffect(() => {
    channelFormFetchRef.current = channelFormFetch;
    channelFormUpdateFetchRef.current = channelFormUpdateFetch;
    channelFormSaveFetchRef.current = channelFormSaveFetch;
    channelCredentialsValidateFetchRef.current =
      channelCredentialsValidateFetch;
    channelCancelFetchRef.current = channelCancelFetch;
    channelStartFetchRef.current = channelStartFetch;
  });

  const [selectedType, setSelectedType] = useState<ChannelType | null>(
    initialSelectedType,
  );
  const [configValues, setConfigValues] = useState<Record<string, string>>({});
  const [channelName, setChannelName] = useState('');
  const [accountIdInput, setAccountIdInput] = useState(accountId || '');
  const [connecting, setConnecting] = useState(false);
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [isExistingConfig, setIsExistingConfig] = useState(false);
  const firstInputRef = useRef<InputRef>(null);
  const [validationResult, setValidationResult] = useState<{
    valid: boolean;
    errors: string[];
    warnings: string[];
  } | null>(null);

  const meta: ChannelMeta | null = selectedType
    ? CHANNEL_META[selectedType]
    : null;
  const shouldUseCredentialValidation = selectedType !== 'feishu';
  const usesManagedQrAccounts = usesPluginManagedQrAccounts(selectedType);
  const showAccountIdEditor = allowEditAccountId && !usesManagedQrAccounts;
  const resolvedAccountId = usesManagedQrAccounts
    ? (accountId ?? undefined)
    : showAccountIdEditor
      ? accountIdInput.trim()
      : (accountId ??
        (agentId ? (agentId === 'main' ? 'default' : agentId) : undefined));

  useEffect(() => {
    setSelectedType(initialSelectedType);
  }, [initialSelectedType]);

  useEffect(() => {
    setAccountIdInput(accountId || '');
  }, [accountId]);

  useEffect(() => {
    if (!selectedType) {
      setConfigValues({});
      setChannelName('');
      setIsExistingConfig(false);
      setValidationResult(null);
      setQrCode(null);
      setConnecting(false);
      return;
    }

    const shouldLoadExistingConfig =
      allowExistingConfig && configuredTypes.includes(selectedType);
    if (!shouldLoadExistingConfig) {
      setConfigValues({});
      setIsExistingConfig(false);
      setLoadingConfig(false);
      setChannelName(showChannelName ? CHANNEL_NAMES[selectedType] : '');
      return;
    }

    if (initialConfigValues) {
      setConfigValues(initialConfigValues);
      setIsExistingConfig(Object.keys(initialConfigValues).length > 0);
      setLoadingConfig(false);
      setChannelName(showChannelName ? CHANNEL_NAMES[selectedType] : '');
      return;
    }

    let cancelled = false;
    setLoadingConfig(true);
    setChannelName(showChannelName ? CHANNEL_NAMES[selectedType] : '');

    (async () => {
      try {
        /* 获取渠道已有配置表单值 */
        const resp = await channelFormFetchRef.current({
          data: { channelType: selectedType, accountId: resolvedAccountId },
        });
        if (cancelled) return;

        const result = resp.data;
        if (
          result.success &&
          result.values &&
          Object.keys(result.values).length > 0
        ) {
          setConfigValues(result.values);
          setIsExistingConfig(true);
        } else {
          setConfigValues({});
          setIsExistingConfig(false);
        }
      } catch {
        if (!cancelled) {
          setConfigValues({});
          setIsExistingConfig(false);
        }
      } finally {
        if (!cancelled) setLoadingConfig(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    allowExistingConfig,
    configuredTypes,
    initialConfigValues,
    resolvedAccountId,
    selectedType,
    showChannelName,
  ]);

  useEffect(() => {
    if (
      selectedType &&
      !loadingConfig &&
      showChannelName &&
      firstInputRef.current
    ) {
      firstInputRef.current.focus();
    }
  }, [selectedType, loadingConfig, showChannelName]);

  const finishSave = useCallback(
    async (channelType: ChannelType) => {
      const displayName =
        showChannelName && channelName.trim()
          ? channelName.trim()
          : CHANNEL_NAMES[channelType];
      const existingChannel = channels.find(
        (channel) => channel.type === channelType,
      );

      if (!existingChannel) {
        await channelAddFetchRef.current({
          data: {
            type: channelType,
            name: displayName,
            token: meta?.configFields[0]?.key
              ? configValues[meta.configFields[0].key]
              : undefined,
          },
        });
      } else {
        await fetchChannels();
      }

      await onChannelSaved?.(channelType);
    },
    [
      channelName,
      channels,
      configValues,
      fetchChannels,
      meta?.configFields,
      onChannelSaved,
      showChannelName,
    ],
  );

  const finishSaveRef = useRef(finishSave);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    finishSaveRef.current = finishSave;
  }, [finishSave]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  function normalizeQrImageSource(data: {
    qr?: string;
    raw?: string;
  }): string | null {
    const qr = typeof data.qr === 'string' ? data.qr.trim() : '';
    if (qr) {
      if (
        qr.startsWith('data:image') ||
        qr.startsWith('http://') ||
        qr.startsWith('https://')
      ) {
        return qr;
      }
      return `data:image/png;base64,${qr}`;
    }

    const raw = typeof data.raw === 'string' ? data.raw.trim() : '';
    if (!raw) return null;
    if (
      raw.startsWith('data:image') ||
      raw.startsWith('http://') ||
      raw.startsWith('https://')
    ) {
      return raw;
    }
    return null;
  }

  useEffect(() => {
    if (!selectedType || meta?.connectionType !== 'qr') return;
    const channelType = selectedType;

    const onQr = (...args: unknown[]) => {
      const data = args[0] as { qr?: string; raw?: string };
      const nextQr = normalizeQrImageSource(data);
      if (!nextQr) return;
      setQrCode(nextQr);
      setConnecting(false);
    };

    const onSuccess = async (...args: unknown[]) => {
      const data = args[0] as { accountId?: string } | undefined;
      void data?.accountId;
      successRef.current(`${CHANNEL_NAMES[channelType]} 已连接`);
      try {
        if (channelType === 'whatsapp') {
          /* 保存 WhatsApp 配置（启用状态） */
          const saveResp = await channelFormUpdateFetchRef.current({
            data: {
              channelType: 'whatsapp',
              config: { enabled: true },
              accountId: resolvedAccountId,
            },
          });
          const saveResult = saveResp.data;
          if (!saveResult?.success) {
            throw new Error(
              saveResult?.error || 'Failed to save WhatsApp config',
            );
          }
        }

        try {
          await finishSaveRef.current(channelType);
        } catch (postSaveError) {
          warningRef.current('配置已保存，但刷新失败');
          console.warn(
            'Channel saved but post-save refresh failed:',
            postSaveError,
          );
        }
        onCloseRef.current();
      } catch (err) {
        errorRef.current(`配置失败: ${String(err)}`);
        setConnecting(false);
      }
    };

    const onError = (...args: unknown[]) => {
      const err =
        typeof args[0] === 'string'
          ? args[0]
          : String(
              (args[0] as { message?: string } | undefined)?.message || args[0],
            );
      errorRef.current(`${CHANNEL_NAMES[channelType]} 连接失败: ${err}`);
      setQrCode(null);
      setConnecting(false);
    };

    const removeQrListener = subscribeHostEvent(
      buildQrChannelEventName(channelType, 'qr'),
      onQr,
    );
    const removeSuccessListener = subscribeHostEvent(
      buildQrChannelEventName(channelType, 'success'),
      onSuccess,
    );
    const removeErrorListener = subscribeHostEvent(
      buildQrChannelEventName(channelType, 'error'),
      onError,
    );

    return () => {
      removeQrListener();
      removeSuccessListener();
      removeErrorListener();
      /* 取消渠道操作 */
      channelCancelFetchRef
        .current({
          data: { channelType, accountId: resolvedAccountId },
        })
        .catch(() => {});
    };
  }, [meta?.connectionType, resolvedAccountId, selectedType]);

  const handleValidate = async () => {
    if (!selectedType || !shouldUseCredentialValidation) return;

    setValidating(true);
    setValidationResult(null);

    try {
      /* 验证渠道凭证 */
      const resp = await channelCredentialsValidateFetchRef.current({
        data: { channelType: selectedType, config: configValues },
      });
      const result = resp.data;

      const warnings = result.warnings || [];
      if (result.valid && result.details) {
        const details = result.details;
        if (details.botUsername) warnings.push(`Bot: @${details.botUsername}`);
        if (details.guildName) warnings.push(`Server: ${details.guildName}`);
        if (details.channelName)
          warnings.push(`Channel: #${details.channelName}`);
      }

      setValidationResult({
        valid: result.valid || false,
        errors: result.errors || [],
        warnings,
      });
    } catch (err) {
      setValidationResult({
        valid: false,
        errors: [String(err)],
        warnings: [],
      });
    } finally {
      setValidating(false);
    }
  };

  const handleConnect = async () => {
    if (!selectedType || !meta) return;

    setConnecting(true);
    setValidationResult(null);

    try {
      if (showAccountIdEditor) {
        const nextAccountId = accountIdInput.trim();
        if (!nextAccountId) {
          error('账号 ID 无效');
          setConnecting(false);
          return;
        }
        const duplicateExists = existingAccountIds.some(
          (id) => id === nextAccountId && id !== (accountId || '').trim(),
        );
        if (duplicateExists) {
          error(`账号 ID "${nextAccountId}" 已存在`);
          setConnecting(false);
          return;
        }
      }

      if (meta.connectionType === 'qr') {
        /* 启动 QR 渠道连接 */
        await channelStartFetchRef.current({
          data: { channelType: selectedType, accountId: resolvedAccountId },
        });
        return;
      }

      if (meta.connectionType === 'token' && shouldUseCredentialValidation) {
        /* 连接时先验证凭证 */
        const validateResp = await channelCredentialsValidateFetchRef.current({
          data: { channelType: selectedType, config: configValues },
        });
        const validationResponse = validateResp.data;

        if (!validationResponse.valid) {
          setValidationResult({
            valid: false,
            errors: validationResponse.errors || ['验证失败'],
            warnings: validationResponse.warnings || [],
          });
          setConnecting(false);
          return;
        }

        const warnings = validationResponse.warnings || [];
        if (validationResponse.details) {
          const details = validationResponse.details;
          if (details.botUsername)
            warnings.push(`机器人: @${details.botUsername}`);
          if (details.guildName) warnings.push(`服务器: ${details.guildName}`);
          if (details.channelName)
            warnings.push(`频道: #${details.channelName}`);
        }

        setValidationResult({
          valid: true,
          errors: [],
          warnings,
        });
      }

      /* 保存渠道配置 */
      const config: Record<string, unknown> = { ...configValues };
      const saveResp = await channelFormSaveFetchRef.current({
        data: {
          channelType: selectedType,
          config,
          accountId: resolvedAccountId,
        },
      });
      const saveResult = saveResp.data;
      if (!saveResult?.success) {
        throw new Error(saveResult?.error || '保存渠道配置失败');
      }
      if (typeof saveResult.warning === 'string' && saveResult.warning) {
        warning(saveResult.warning);
      }

      try {
        await finishSave(selectedType);
      } catch (postSaveError) {
        warning('配置已保存，但刷新失败');
        console.warn(
          'Channel saved but post-save refresh failed:',
          postSaveError,
        );
      }

      success(`${meta.name} 已保存`);
      success(`${meta.name} 正在连接`);
      await new Promise((resolve) => setTimeout(resolve, 800));
      onClose();
    } catch (err) {
      error(`配置失败: ${String(err)}`);
      setConnecting(false);
    }
  };

  const openDocs = () => {
    if (!meta?.docsUrl) return;
    const url = meta.docsUrl;
    try {
      if (window.electron?.openExternal) {
        window.electron.openExternal(url);
      } else {
        window.open(url, '_blank');
      }
    } catch {
      window.open(url, '_blank');
    }
  };

  const isFormValid = () => {
    if (!meta) return false;
    return meta.configFields
      .filter((field) => field.required)
      .every((field) => configValues[field.key]?.trim());
  };

  const updateConfigValue = (key: string, value: string) => {
    setConfigValues((prev) => ({ ...prev, [key]: value }));
  };

  const toggleSecretVisibility = (key: string) => {
    setShowSecrets((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const modalTitle = selectedType
    ? isExistingConfig
      ? `更新 ${CHANNEL_NAMES[selectedType]} 配置`
      : `配置 ${CHANNEL_NAMES[selectedType]}`
    : '添加渠道';

  const renderContent = () => {
    if (!selectedType) {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {getPrimaryChannels().map((type) => {
            const channelMeta = CHANNEL_META[type];
            const isConfigured = configuredTypes.includes(type);
            return (
              <button
                key={type}
                onClick={() => setSelectedType(type)}
                className={cn(
                  'group flex items-start gap-4 p-4 rounded-2xl transition-all text-left border relative overflow-hidden bg-muted shadow-sm',
                  isConfigured
                    ? 'border-green-500/40 bg-green-500/5 dark:bg-green-500/10'
                    : 'border-border hover:bg-muted',
                )}
              >
                <div className="h-[46px] w-[46px] shrink-0 flex items-center justify-center text-foreground bg-muted border border-border rounded-full shadow-sm">
                  <ChannelLogo type={type} />
                </div>
                <div className="flex flex-col flex-1 min-w-0 py-0.5 mt-1">
                  <div className="flex items-center gap-2 mb-1">
                    <p className="text-[16px] font-semibold text-foreground truncate">
                      {channelMeta.name}
                    </p>
                    {channelMeta.isPlugin && (
                      <Badge
                        variant="secondary"
                        className="font-mono text-[10px] font-medium px-2 py-0.5 rounded-full bg-black/[0.04] dark:bg-white/[0.08] border-0 shadow-none text-foreground/70"
                      >
                        插件
                      </Badge>
                    )}
                  </div>
                  <p className="text-[13.5px] text-muted-foreground line-clamp-2 leading-[1.5]">
                    {channelMeta.description}
                  </p>
                  <p className="text-[12px] font-medium text-muted-foreground/80 mt-2">
                    {channelMeta.connectionType === 'qr'
                      ? '扫码连接'
                      : '令牌验证'}
                  </p>
                </div>
                {isConfigured && (
                  <Badge className="absolute top-3 right-3 text-[10px] font-medium rounded-full bg-green-600 hover:bg-green-600">
                    已配置
                  </Badge>
                )}
              </button>
            );
          })}
        </div>
      );
    }

    if (qrCode) {
      return (
        <div className="text-center space-y-6">
          <div className="bg-muted p-4 rounded-3xl inline-block shadow-sm border border-border">
            {qrCode.startsWith('data:image') ||
            qrCode.startsWith('http://') ||
            qrCode.startsWith('https://') ? (
              <img
                src={qrCode}
                alt="Scan QR Code"
                className="w-64 h-64 object-contain rounded-2xl"
              />
            ) : (
              <div className="w-64 h-64 bg-white dark:bg-background rounded-2xl flex items-center justify-center">
                <QrcodeOutlined
                  style={{ fontSize: 128 }}
                  className="text-gray-400"
                />
              </div>
            )}
          </div>
          <p className="text-[14px] text-muted-foreground">
            请使用 {meta?.name} 扫描二维码
          </p>
          <div className="flex justify-center gap-2">
            <Button
              variant="outline"
              className={outlineButtonClasses}
              onClick={() => {
                setQrCode(null);
                void handleConnect();
              }}
            >
              刷新二维码
            </Button>
          </div>
        </div>
      );
    }

    if (loadingConfig) {
      return (
        <div className="flex items-center justify-center py-10 rounded-2xl bg-muted border border-border">
          <LoadingOutlined
            style={{ fontSize: 24 }}
            className="animate-spin text-muted-foreground"
          />
          <span className="ml-2 text-[14px] text-muted-foreground">
            加载配置中...
          </span>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        {isExistingConfig && (
          <div className="bg-blue-500/10 text-blue-600 dark:text-blue-400 p-4 rounded-2xl text-[13.5px] flex items-center gap-2 border border-blue-500/20">
            <CheckCircleOutlined
              style={{ fontSize: 16 }}
              className="shrink-0"
            />
            <span>此渠道已配置，您可以更新设置</span>
          </div>
        )}

        <div className="bg-muted p-4 rounded-2xl space-y-4 shadow-sm border border-border">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className={labelClasses}>如何连接</p>
              <p className="text-[13px] text-muted-foreground mt-1">
                {meta ? meta.description : ''}
              </p>
            </div>
            <Button
              variant="outline"
              className={cn(outlineButtonClasses, 'h-8 px-3 shrink-0')}
              onClick={openDocs}
            >
              <BookOutlined style={{ fontSize: 12, marginRight: 4 }} />
              查看文档
              <ExportOutlined style={{ fontSize: 12, marginLeft: 4 }} />
            </Button>
          </div>
          <ol className="list-decimal pl-5 text-[13px] text-muted-foreground leading-relaxed space-y-1.5">
            {meta?.instructions.map((instruction, index) => (
              <li key={index}>{instruction}</li>
            ))}
          </ol>
        </div>

        {showChannelName && (
          <div className="space-y-2.5">
            <Label htmlFor="name" className={labelClasses}>
              渠道名称
            </Label>
            <Input
              ref={firstInputRef}
              id="name"
              placeholder={meta?.name ? `${meta.name} 账号` : '输入渠道名称'}
              value={channelName}
              onChange={(event) => setChannelName(event.target.value)}
              className={inputClasses}
            />
          </div>
        )}

        {showAccountIdEditor && (
          <div className="space-y-2.5">
            <Label htmlFor="account-id" className={labelClasses}>
              自定义账号 ID
            </Label>
            <Input
              id="account-id"
              value={accountIdInput}
              onChange={(event) => setAccountIdInput(event.target.value)}
              placeholder="输入自定义账号 ID"
              className={inputClasses}
            />
            <p className="text-[12px] text-muted-foreground">
              为该配置设置一个唯一标识符，便于管理多个账号
            </p>
          </div>
        )}

        <div className="space-y-4">
          {meta?.configFields.map((field) => (
            <ConfigField
              key={field.key}
              field={field}
              value={configValues[field.key] || ''}
              onChange={(value) => updateConfigValue(field.key, value)}
              showSecret={showSecrets[field.key] || false}
              onToggleSecret={() => toggleSecretVisibility(field.key)}
            />
          ))}
        </div>

        {validationResult && (
          <div
            className={cn(
              'p-4 rounded-2xl text-sm border',
              validationResult.valid
                ? 'bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/20'
                : 'bg-destructive/10 text-destructive border-destructive/20',
            )}
          >
            <div className="flex items-start gap-2">
              {validationResult.valid ? (
                <CheckCircleOutlined
                  style={{ fontSize: 16 }}
                  className="mt-0.5 shrink-0"
                />
              ) : (
                <ExclamationCircleOutlined
                  style={{ fontSize: 16 }}
                  className="mt-0.5 shrink-0"
                />
              )}
              <div className="min-w-0">
                <h4 className="font-medium mb-1">
                  {validationResult.valid ? '凭证已验证' : '验证失败'}
                </h4>
                {validationResult.errors.length > 0 && (
                  <ul className="list-disc list-inside space-y-0.5">
                    {validationResult.errors.map((err, index) => (
                      <li key={index}>{err}</li>
                    ))}
                  </ul>
                )}
                {validationResult.valid &&
                  validationResult.warnings.length > 0 && (
                    <div className="mt-1 text-green-600 dark:text-green-400 space-y-0.5">
                      {validationResult.warnings.map((info, index) => (
                        <p key={index} className="text-xs">
                          {info}
                        </p>
                      ))}
                    </div>
                  )}
                {!validationResult.valid &&
                  validationResult.warnings.length > 0 && (
                    <div className="mt-2 text-yellow-600 dark:text-yellow-500">
                      <p className="font-medium text-xs uppercase mb-1">警告</p>
                      <ul className="list-disc list-inside space-y-0.5">
                        {validationResult.warnings.map((warn, index) => (
                          <li key={index}>{warn}</li>
                        ))}
                      </ul>
                    </div>
                  )}
              </div>
            </div>
          </div>
        )}

        <Separator className="bg-muted" />

        <div className="flex flex-col sm:flex-row sm:justify-end gap-3 pt-2">
          <div className="flex flex-col sm:flex-row gap-2">
            {meta?.connectionType === 'token' &&
              shouldUseCredentialValidation && (
                <Button
                  variant="outline"
                  onClick={handleValidate}
                  disabled={validating}
                  className={outlineButtonClasses}
                >
                  {validating ? (
                    <>
                      <LoadingOutlined
                        style={{ fontSize: 16, marginRight: 8 }}
                        className="animate-spin"
                      />
                      验证中...
                    </>
                  ) : (
                    <>
                      <SafetyCertificateOutlined
                        style={{ fontSize: 16, marginRight: 8 }}
                      />
                      验证配置
                    </>
                  )}
                </Button>
              )}
            <Button
              onClick={() => {
                void handleConnect();
              }}
              disabled={
                connecting ||
                !isFormValid() ||
                (showAccountIdEditor && !accountIdInput.trim())
              }
              className={primaryButtonClasses}
            >
              {connecting ? (
                <>
                  <LoadingOutlined
                    style={{ fontSize: 16, marginRight: 8 }}
                    className="animate-spin"
                  />
                  {meta?.connectionType === 'qr'
                    ? '正在生成二维码...'
                    : '验证并保存中...'}
                </>
              ) : meta?.connectionType === 'qr' ? (
                '生成二维码'
              ) : (
                <>
                  <CheckOutlined style={{ fontSize: 16, marginRight: 8 }} />
                  {isExistingConfig ? '更新并重新连接' : '保存并连接'}
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <Modal
      open={open}
      title={modalTitle}
      footer={null}
      onCancel={onClose}
      width={720}
    >
      <div className="space-y-6 p-6 pt-4 max-h-[calc(var(--ocw-h)*0.6)] overflow-y-auto">
        {renderContent()}
      </div>
    </Modal>
  );
}

interface ConfigFieldProps {
  field: ChannelConfigField;
  value: string;
  onChange: (value: string) => void;
  showSecret: boolean;
  onToggleSecret: () => void;
}

function ChannelLogo({ type }: { type: ChannelType }) {
  switch (type) {
    case 'telegram':
      return (
        <img
          src={telegramIcon}
          alt="Telegram"
          className="w-[22px] h-[22px] dark:invert"
        />
      );
    case 'discord':
      return (
        <img
          src={discordIcon}
          alt="Discord"
          className="w-[22px] h-[22px] dark:invert"
        />
      );
    case 'whatsapp':
      return (
        <img
          src={whatsappIcon}
          alt="WhatsApp"
          className="w-[22px] h-[22px] dark:invert"
        />
      );
    case 'wechat':
      return (
        <img
          src={wechatIcon}
          alt="WeChat"
          className="w-[22px] h-[22px] dark:invert"
        />
      );
    case 'dingtalk':
      return (
        <img
          src={dingtalkIcon}
          alt="DingTalk"
          className="w-[22px] h-[22px] dark:invert"
        />
      );
    case 'feishu':
      return (
        <img
          src={feishuIcon}
          alt="Feishu"
          className="w-[22px] h-[22px] dark:invert"
        />
      );
    case 'wecom':
      return (
        <img
          src={wecomIcon}
          alt="WeCom"
          className="w-[22px] h-[22px] dark:invert"
        />
      );
    case 'qqbot':
      return (
        <img src={qqIcon} alt="QQ" className="w-[22px] h-[22px] dark:invert" />
      );
    default:
      return <span className="text-[22px]">{CHANNEL_ICONS[type] || '💬'}</span>;
  }
}

function ConfigField({
  field,
  value,
  onChange,
  showSecret,
  onToggleSecret,
}: ConfigFieldProps) {
  const isPassword = field.type === 'password';

  return (
    <div className="space-y-2.5">
      <Label htmlFor={field.key} className={labelClasses}>
        {field.label}
        {field.required && <span className="text-destructive ml-1">*</span>}
      </Label>
      <div className="flex gap-2">
        <Input
          id={field.key}
          type={isPassword && !showSecret ? 'password' : 'text'}
          placeholder={field.placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={inputClasses}
        />
        {isPassword && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={onToggleSecret}
            className="h-[44px] w-[44px] rounded-xl bg-muted border-border text-muted-foreground hover:text-foreground shrink-0 shadow-sm"
          >
            {showSecret ? (
              <EyeInvisibleOutlined style={{ fontSize: 16 }} />
            ) : (
              <EyeOutlined style={{ fontSize: 16 }} />
            )}
          </Button>
        )}
      </div>
      {field.description && (
        <p className="text-[13px] text-muted-foreground leading-relaxed">
          {field.description}
        </p>
      )}
      {field.envVar && (
        <p className="text-[12px] text-muted-foreground/70 font-mono">
          环境变量: {field.envVar}
        </p>
      )}
    </div>
  );
}
