/**
 * 公司卡片组件
 * 显示公司信息，支持选中、编辑、删除操作
 */
import React, { useCallback } from 'react';
import { Modal, Button } from 'antd';
import styled from 'styled-components';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { useCompanyStore } from '../stores/companyStore';
import { useCompanyDelete } from '../../../apis';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  COMPANY_STATUS_CONFIG,
  COLLABORATION_MODE_CONFIG,
} from '../types/company';
import type { Company } from '../types/company';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';

/* 卡片容器 */
const CardWrapper = styled.div<{ $active: boolean }>`
  display: flex;
  flex-direction: column;
  padding: 12px 16px;
  border-radius: 10px;
  border: 1px solid
    ${(p) => (p.$active ? WhiteColor.Primary : WhiteColor.BorderColorTwo)};
  background: ${(p) =>
    p.$active ? 'rgba(44, 104, 255, 0.05)' : WhiteColor.White};
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    border-color: ${WhiteColor.Primary};
  }
`;

/* 卡片头部 */
const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
`;

/* 公司图标 */
const CompanyIcon = styled.span`
  font-size: 24px;
`;

/* 公司名称 */
const CompanyName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.TextPrimary};
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 状态标签 */
const StatusTag = styled.span<{ $color: string }>`
  font-size: ${FontSize.XSmall};
  color: ${(p) => p.$color};
  padding: 1px 6px;
  border-radius: 4px;
  background: ${(p) => p.$color}15;
`;

/* 公司描述 */
const CompanyDesc = styled.p`
  font-size: ${FontSize.Small};
  color: ${WhiteColor.TextSecondary};
  margin: 4px 0 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 卡片底部 */
const CardFooter = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
`;

/* 协作模式标签 */
const ModeTag = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.TextSecondary};
`;

/* 操作按钮行 */
const ActionRow = styled.div`
  display: flex;
  gap: 8px;
`;

/* 操作按钮行 */
interface CompanyCardProps {
  /* 公司实体 */
  company: Company;
}

/* 公司卡片组件 */
export const CompanyCard: React.FC<CompanyCardProps> = ({ company }) => {
  const { containerId } = useWindowWrapperConfigContext();
  /* Store */
  const activeCompanyId = useCompanyStore((s) => s.activeCompanyId);
  const setActiveCompanyId = useCompanyStore((s) => s.setActiveCompanyId);
  const showCompanyEditor = useCompanyStore((s) => s.showCompanyEditor);
  const removeCompany = useCompanyStore((s) => s.removeCompany);

  /* API */
  const [, deleteCompanyFetch] = useCompanyDelete();

  /* 消息提示 */
  const { error: showError } = useMessage();

  /* 是否选中 */
  const isActive = activeCompanyId === company.id;

  /* 状态配置 */
  const statusConfig = COMPANY_STATUS_CONFIG[company.status];

  /* 协作模式配置 */
  const modeConfig =
    COLLABORATION_MODE_CONFIG[company.policy.collaborationMode];

  /* 点击卡片 */
  const handleClick = useCallback(() => {
    setActiveCompanyId(company.id);
  }, [company.id, setActiveCompanyId]);

  /* 编辑公司 */
  const handleEdit = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      showCompanyEditor(company.id);
    },
    [company.id, showCompanyEditor],
  );

  /* 删除公司 */
  const handleDelete = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      Modal.confirm({
        title: `删除公司"${company.name}"`,
        content: '删除后不可恢复，确认删除？',
        okType: 'danger',
        okText: '确认删除',
        cancelText: '取消',
        getContainer: () =>
          containerId
            ? (document.querySelector(`#${containerId}`) as HTMLElement)
            : document.body,

        onOk: async () => {
          const result = await deleteCompanyFetch({
            data: { companyId: company.id },
          });
          if (result?.data?.success) {
            removeCompany(company.id);
          } else {
            showError(result?.data?.error?.message ?? '删除公司失败');
          }
        },
      });
    },
    [
      company.name,
      company.id,
      containerId,
      deleteCompanyFetch,
      removeCompany,
      showError,
    ],
  );

  return (
    <CardWrapper $active={isActive} onClick={handleClick}>
      <CardHeader>
        <CompanyIcon>{company.icon ?? '🏢'}</CompanyIcon>
        <CompanyName>{company.name}</CompanyName>
        {statusConfig && (
          <StatusTag $color={statusConfig.color}>
            {statusConfig.label}
          </StatusTag>
        )}
      </CardHeader>
      {company.description && <CompanyDesc>{company.description}</CompanyDesc>}
      <CardFooter>
        {modeConfig && (
          <ModeTag>
            {modeConfig.icon} {modeConfig.label}
          </ModeTag>
        )}
        <ActionRow>
          <Button type="link" size="small" onClick={handleEdit}>
            编辑
          </Button>
          <Button type="link" size="small" danger onClick={handleDelete}>
            删除
          </Button>
        </ActionRow>
      </CardFooter>
    </CardWrapper>
  );
};
