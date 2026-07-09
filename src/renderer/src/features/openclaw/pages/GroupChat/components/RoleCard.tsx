/**
 * 角色卡片组件
 * 展示角色信息：图标、名称、描述、能力标签、模型层级
 */
import React, { useCallback, useMemo } from 'react';
import type { RoleDefinition } from '../types/role';
import { CAPABILITY_CONFIG, MODEL_TIER_CONFIG } from '../types/role';
import { useRoleStore } from '../stores/roleStore';
import { useRoleDelete } from '../../../apis';
import { confirm } from '../../../../../components/confirm';
import { Button } from 'antd';
import styled from 'styled-components';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

/* 角色卡片容器 */
const CardWrapper = styled.div`
  padding: 16px;
  border-radius: 12px;
  background: ${WhiteColor.White};
  border: 1px solid ${WhiteColor.BorderColorTwo};
  cursor: pointer;
  transition:
    border-color 0.2s ease-out,
    transform 0.2s ease-out;

  &:hover {
    border-color: ${WhiteColor.Primary};
    transform: translateY(-2px);
  }
`;

/* 卡片头部 */
const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
`;

/* 角色图标 */
const RoleIcon = styled.span`
  font-size: 24px;
`;

/* 角色名称 */
const RoleName = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.TextPrimary};
  flex: 1;
`;

/* 模型层级标签 */
const TierBadge = styled.span<{ $color: string }>`
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: ${FontWeight.Medium};
  background: ${(props) => props.$color}15;
  color: ${(props) => props.$color};
`;

/* 角色描述 */
const RoleDesc = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.TextDesc};
  margin-bottom: 8px;
  line-height: 1.4;
`;

/* 能力标签容器 */
const CapTags = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
`;

/* 能力标签 */
const CapTag = styled.span<{ $color: string }>`
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 11px;
  background: ${(props) => props.$color}10;
  color: ${(props) => props.$color};
`;

/* 操作按钮组 */
const ActionRow = styled.div`
  display: flex;
  gap: 8px;
  margin-top: 10px;
  justify-content: flex-end;
`;

/* 角色卡片Props */
interface RoleCardProps {
  /* 角色数据 */
  role: RoleDefinition;
}

/* 角色卡片组件 */
export const RoleCard: React.FC<RoleCardProps> = ({ role }) => {
  /* Store */
  const showRoleEditor = useRoleStore((s) => s.showRoleEditor);
  const removeRole = useRoleStore((s) => s.removeRole);

  /* API */
  const [, deleteRoleFetch] = useRoleDelete();

  /* 模型层级配置 */
  const tierConfig = useMemo(() => {
    if (!role.recommendedModelTier) return null;
    return MODEL_TIER_CONFIG[role.recommendedModelTier] ?? null;
  }, [role.recommendedModelTier]);

  /* 编辑角色 */
  const handleEdit = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      showRoleEditor(role.id);
    },
    [role.id, showRoleEditor],
  );

  /* 删除角色 */
  const handleDelete = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      confirm({
        title: `删除角色"${role.name}"`,
        content: '删除后不可恢复，确认删除？',
        okType: 'danger',
        okText: '确认删除',
        cancelText: '取消',
        onOk: async () => {
          await deleteRoleFetch({ data: { id: role.id } });
          removeRole(role.id);
        },
      });
    },
    [role.name, role.id, deleteRoleFetch, removeRole],
  );

  return (
    <CardWrapper>
      <CardHeader>
        <RoleIcon>{role.icon ?? '👤'}</RoleIcon>
        <RoleName>{role.name}</RoleName>
        {tierConfig && (
          <TierBadge $color={tierConfig.color}>
            {tierConfig.icon} {tierConfig.label}
          </TierBadge>
        )}
      </CardHeader>
      <RoleDesc>{role.description || `${role.role} - ${role.goal}`}</RoleDesc>
      <CapTags>
        {role.capabilities.map((cap) => {
          const config = CAPABILITY_CONFIG[cap];
          return config ? (
            <CapTag key={cap} $color={config.color}>
              {config.icon} {config.label}
            </CapTag>
          ) : null;
        })}
      </CapTags>
      {!role.isBuiltin && (
        <ActionRow>
          <Button type="link" size="small" onClick={handleEdit}>编辑</Button>
          <Button type="link" size="small" danger onClick={handleDelete}>
            删除
          </Button>
        </ActionRow>
      )}
    </CardWrapper>
  );
};
