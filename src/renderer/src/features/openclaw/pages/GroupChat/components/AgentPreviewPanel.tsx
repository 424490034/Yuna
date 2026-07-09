/**
 * Agent预览编辑面板
 * 展示Agent详细信息并支持编辑名称、角色、目标、背景和能力标签
 */
import React, { useCallback, useMemo } from 'react';
import { Modal } from '../../../../../components/Modal';
import { useRepoImportStore } from '../stores/repoImportStore';
import { RoleCapability, CAPABILITY_CONFIG } from '../types/role';
import { convertCapabilities } from '../utils/repoImportUtils';
import {
  PreviewPanelWrapper,
  FieldGroup,
  FieldLabel,
  FieldInput,
  FieldTextarea,
  CapabilitiesArea,
  CapabilityTag,
  SourceInfo,
  EditHint,
} from './AgentPreviewPanelStyles';

/* Agent预览编辑面板组件 */
export const AgentPreviewPanel: React.FC = () => {
  const scanResult = useRepoImportStore((s) => s.scanResult);
  const previewIndex = useRepoImportStore((s) => s.previewIndex);
  const editedAgents = useRepoImportStore((s) => s.editedAgents);
  const setPreviewIndex = useRepoImportStore((s) => s.setPreviewIndex);
  const updateEditedAgent = useRepoImportStore((s) => s.updateEditedAgent);

  /* 当前预览的Agent（优先使用编辑后的数据） */
  const agent = useMemo(() => {
    if (!scanResult || previewIndex === null) {
      return null;
    }
    return editedAgents[previewIndex] ?? scanResult.agents[Number(previewIndex)] ?? null;
  }, [scanResult, previewIndex, editedAgents]);

  /* 更新Agent字段 */
  const updateField = useCallback((field: string, value: string) => {
    if (!agent || previewIndex === null) {
      return;
    }
    updateEditedAgent(previewIndex, { ...agent, [field]: value });
  }, [agent, previewIndex, updateEditedAgent]);

  /* 切换能力标签 */
  const toggleCapability = useCallback((cap: RoleCapability) => {
    if (!agent || previewIndex === null) {
      return;
    }
    const currentCaps = convertCapabilities(agent.capabilities);
    const newCaps = currentCaps.includes(cap)
      ? currentCaps.filter((c) => c !== cap)
      : [...currentCaps, cap];
    updateEditedAgent(previewIndex, {
      ...agent,
      capabilities: newCaps.length > 0 ? newCaps : [RoleCapability.TaskDecomposition],
    });
  }, [agent, previewIndex, updateEditedAgent]);

  /* 当前选中的能力集合 */
  const activeCapabilities = useMemo(() => {
    if (!agent) {
      return new Set<RoleCapability>();
    }
    return new Set(convertCapabilities(agent.capabilities));
  }, [agent]);

  /* 关闭弹窗 */
  const handleClose = useCallback(() => {
    setPreviewIndex(null);
  }, [setPreviewIndex]);

  if (!agent || previewIndex === null) {
    return null;
  }

  return (
    <Modal
      title={`预览: ${agent.name}`}
      open={true}
      closable={true}
      maskClosable={true}
      footer={null}
      width={480}
      centered
      onCancel={handleClose}
    >
      <PreviewPanelWrapper>
        {/* 来源文件信息 */}
        <SourceInfo>来源: {agent.sourceFileName}</SourceInfo>

        {/* 编辑提示 */}
        <EditHint>可在导入前编辑以下字段</EditHint>

        {/* 名称 */}
        <FieldGroup>
          <FieldLabel>名称（最多20字符）</FieldLabel>
          <FieldInput
            value={agent.name}
            onChange={(e) => updateField('name', e.target.value)}
            maxLength={20}
          />
        </FieldGroup>

        {/* 描述 */}
        <FieldGroup>
          <FieldLabel>描述</FieldLabel>
          <FieldInput
            value={agent.description}
            onChange={(e) => updateField('description', e.target.value)}
          />
        </FieldGroup>

        {/* 角色 */}
        <FieldGroup>
          <FieldLabel>角色 (Role)</FieldLabel>
          <FieldTextarea
            value={agent.role}
            onChange={(e) => updateField('role', e.target.value)}
          />
        </FieldGroup>

        {/* 目标 */}
        <FieldGroup>
          <FieldLabel>目标 (Goal)</FieldLabel>
          <FieldTextarea
            value={agent.goal}
            onChange={(e) => updateField('goal', e.target.value)}
          />
        </FieldGroup>

        {/* 背景 */}
        <FieldGroup>
          <FieldLabel>背景 (Backstory)</FieldLabel>
          <FieldTextarea
            value={agent.backstory}
            onChange={(e) => updateField('backstory', e.target.value)}
            style={{ minHeight: '80px' }}
          />
        </FieldGroup>

        {/* 能力标签 */}
        <FieldGroup>
          <FieldLabel>能力标签</FieldLabel>
          <CapabilitiesArea>
            {Object.values(RoleCapability).map((cap) => {
              const config = CAPABILITY_CONFIG[cap];
              const isActive = activeCapabilities.has(cap);
              return (
                <CapabilityTag
                  key={cap}
                  $active={isActive}
                  onClick={() => toggleCapability(cap)}
                  role="checkbox"
                  aria-checked={isActive}
                >
                  {config.icon} {config.label}
                </CapabilityTag>
              );
            })}
          </CapabilitiesArea>
        </FieldGroup>
      </PreviewPanelWrapper>
    </Modal>
  );
};
