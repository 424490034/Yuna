import React, { useCallback, useEffect, useMemo } from 'react';
import { Spin } from 'antd';
import { Form } from '../../../../components/Form';
import { useWallpaperAttachConfigContext } from '../../providers/useWallpaperAttachConfig';
import {
  WallpaperAttachConfigType,
  DefaultWallpaperAttachConfig,
} from '../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import {
  computeVisibility,
  computeDisabledState,
  computeForcedValues,
} from './utils/configConstraints';
import { useMessage } from '../../../../hooks/useMessage';
import { Wrapper, LoadingWrapper } from './components/Styles';
import { DesktopLayerConfig } from './components/DesktopLayerConfig';
import { WindowAppearanceConfig } from './components/WindowAppearanceConfig';
import { WallpaperPatternConfig } from './components/WallpaperPatternConfig';
import { SmartPerformanceConfig } from './components/SmartPerformanceConfig';
import { AutoPauseConfig } from './components/AutoPauseConfig';
import { WallpaperVolumeConfig } from './components/WallpaperVolumeConfig';
import { TaskbarAccentConfig } from './components/TaskbarAccentConfig';
import { TaskbarInsetsConfig } from './components/TaskbarInsetsConfig';
import { WallpaperShortcutConfig } from './components/WallpaperShortcutConfig';
import { DiagnosticPanel } from './components/DiagnosticPanel';
import { SettingsActionFooter } from './components/SettingsActionFooter';

// info 快捷键生效范围由独立组件即时保存, 不参与壁纸设置表单提交
// info 避免表单中的旧值覆盖刚刚保存的生效范围
const omitShortcutScope = (
  config: WallpaperAttachConfigType,
): Partial<WallpaperAttachConfigType> => {
  const {
    shortcutScopeAll: _shortcutScopeAll,
    shortcutScopeWindows: _shortcutScopeWindows,
    ...rest
  } = config;

  return rest;
};

export const WallpaperSettingsPage = () => {
  const {
    attachConfig,
    loading,
    rebuilding,
    winVersion,
    handleSaveConfig,
    handleApplyConfig,
    handleDiagnostic,
  } = useWallpaperAttachConfigContext();

  const { success, error } = useMessage();

  // info 壁纸设置表单实例
  const [form] = Form.useForm<WallpaperAttachConfigType>();

  // info 当前性能模式监听值
  const performanceMode = Form.useWatch('performanceMode', {
    form,
    preserve: true,
  });

  // info 当前表单配置监听值
  const watchedConfig = Form.useWatch([], {
    form,
    preserve: true,
  }) as WallpaperAttachConfigType | undefined;

  // info 应用强制配置后的远端配置
  const normalizedAttachConfig = useMemo(() => {
    const forced = computeForcedValues(attachConfig, winVersion);
    return { ...attachConfig, ...forced };
  }, [attachConfig, winVersion]);

  // info 当前编辑配置
  const editConfig = useMemo(() => {
    return { ...normalizedAttachConfig, ...watchedConfig };
  }, [normalizedAttachConfig, watchedConfig]);

  // info 当前性能模式
  const currentPerformanceMode = performanceMode ?? editConfig.performanceMode;

  // info 同步远端配置到表单
  useEffect(() => {
    form.setFieldsValue(omitShortcutScope(normalizedAttachConfig));
  }, [form, normalizedAttachConfig]);

  // info 同步表单强制配置值
  useEffect(() => {
    if (!watchedConfig) {
      return;
    }
    const forced = computeForcedValues(editConfig, winVersion);
    const shouldUpdate = Object.entries(forced).some(([key, value]) => {
      const configKey = key as keyof WallpaperAttachConfigType;
      return editConfig[configKey] !== value;
    });
    if (!shouldUpdate) {
      return;
    }
    form.setFieldsValue(forced);
  }, [editConfig, form, watchedConfig, winVersion]);

  // info 计算可见性
  const visibility = useMemo(() => computeVisibility(winVersion), [winVersion]);

  // info 计算禁用状态
  const disabledState = useMemo(
    () => computeDisabledState(editConfig, winVersion),
    [editConfig, winVersion],
  );

  // info 获取应用强制值后的表单配置
  const getForcedFormConfig = useCallback(() => {
    const formConfig = form.getFieldsValue(true) as WallpaperAttachConfigType;
    const forced = computeForcedValues(formConfig, winVersion);
    return { ...formConfig, ...forced };
  }, [form, winVersion]);

  // info 保存配置
  const onSave = useCallback(async () => {
    try {
      const config = getForcedFormConfig();
      await handleSaveConfig(config);
      form.setFieldsValue(config);
      success('配置已保存');
    } catch {
      error('保存失败');
    }
  }, [form, getForcedFormConfig, handleSaveConfig, success, error]);

  // info 应用配置
  const onApply = useCallback(async () => {
    try {
      const config = getForcedFormConfig();
      await handleApplyConfig(config);
      form.setFieldsValue(config);
      success('配置已应用，窗口正在重建...');
    } catch {
      error('应用失败');
    }
  }, [form, getForcedFormConfig, handleApplyConfig, success, error]);

  // info 恢复默认配置
  const onReset = useCallback(async () => {
    try {
      const forced = computeForcedValues(
        DefaultWallpaperAttachConfig,
        winVersion,
      );
      const defaults = { ...DefaultWallpaperAttachConfig, ...forced };
      await handleSaveConfig(defaults);
      form.setFieldsValue(omitShortcutScope(defaults));
      success('已恢复默认配置');
    } catch {
      error('恢复默认失败');
    }
  }, [form, handleSaveConfig, success, error, winVersion]);

  if (loading) {
    return (
      <Wrapper>
        <LoadingWrapper>
          <Spin />
        </LoadingWrapper>
      </Wrapper>
    );
  }

  return (
    <Wrapper>
      <Form
        form={form}
        component={false}
        initialValues={normalizedAttachConfig}
        shouldShowFooter={false}
      >
        <WallpaperPatternConfig
          config={editConfig}
          visibility={visibility}
          disabledState={disabledState}
        />
        <DesktopLayerConfig config={editConfig} disabledState={disabledState} />
        <WindowAppearanceConfig
          config={editConfig}
          visibility={visibility}
          disabledState={disabledState}
        />
        <SmartPerformanceConfig
          config={editConfig}
          visibility={visibility}
          disabledState={disabledState}
        />
        <AutoPauseConfig
          config={editConfig}
          visibility={visibility}
          disabledState={disabledState}
        />
        <WallpaperVolumeConfig
          config={editConfig}
          visibility={visibility}
          disabledState={disabledState}
        />
        <TaskbarAccentConfig
          visibility={visibility}
          disabledState={disabledState}
        />
        <TaskbarInsetsConfig
          visibility={visibility}
          disabledState={disabledState}
        />
        <WallpaperShortcutConfig />
        <DiagnosticPanel
          onDiagnostic={handleDiagnostic}
          onReset={onReset}
          resetDisabled={currentPerformanceMode === 'powerSaving'}
          onSuccess={success}
          onError={error}
        />
        <SettingsActionFooter
          rebuilding={rebuilding}
          onSave={onSave}
          onApply={onApply}
        />
      </Form>
    </Wrapper>
  );
};
