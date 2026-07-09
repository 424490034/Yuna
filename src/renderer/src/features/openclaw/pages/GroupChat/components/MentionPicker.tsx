/**
 * 提及选择器组件
 * 输入@触发角色列表，支持搜索过滤，选择后插入提及标签
 * 参照Botgroup.chat的ChatInput @触发逻辑
 */
import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { useRoleStore } from '../stores/roleStore';
import type { RoleDefinition } from '../types/role';

/* 选择器容器 */
const PickerWrapper = styled.div<{ $visible: boolean }>`
  position: absolute;
  bottom: 100%;
  left: 0;
  width: 280px;
  max-height: 320px;
  margin-bottom: 8px;
  padding: 8px;
  background: ${WhiteColor.White};
  border: 1px solid ${WhiteColor.BorderColorTwo};
  border-radius: 12px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.1);
  overflow: hidden;
  z-index: 100;
  display: ${({ $visible }) => ($visible ? 'flex' : 'none')};
  flex-direction: column;
`;

/* 角色列表 */
const RoleList = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  max-height: 260px;

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background: ${WhiteColor.BorderColorTwo};
    border-radius: 2px;
  }
`;

/* 角色列表项 */
const RoleItem = styled.li<{ $active: boolean }>`
  display: flex;
  align-items: center;
  gap: 10px;
  height: 44px;
  padding: 8px 12px;
  border-radius: 8px;
  cursor: pointer;
  transition: background-color 0.15s ease;
  background: ${({ $active }) => ($active ? WhiteColor.PrimaryLight : 'transparent')};
  color: ${({ $active }) => ($active ? WhiteColor.Primary : WhiteColor.TextPrimary)};

  &:hover {
    background: ${({ $active }) => ($active ? WhiteColor.PrimaryLight : 'rgba(0,0,0,0.04)')};
  }
`;

/* 角色图标 */
const RoleIcon = styled.span`
  font-size: 18px;
  flex-shrink: 0;
`;

/* 角色名称 */
const RoleName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 角色描述 */
const RoleDesc = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.TextDesc};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 空状态 */
const EmptyState = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 0;
  color: ${WhiteColor.TextDesc};
  font-size: ${FontSize.Small};
`;

/* 组件属性 */
interface MentionPickerProps {
  /* 是否可见 */
  visible: boolean;
  /* 过滤文本 */
  filterText: string;
  /* 选择回调 */
  onSelect: (role: RoleDefinition) => void;
  /* 关闭回调 */
  onClose: () => void;
}

/* 提及选择器组件 */
export const MentionPicker: React.FC<MentionPickerProps> = ({
  visible,
  filterText,
  onSelect,
  onClose: _onClose,
}) => {
  /* Store */
  const roles = useRoleStore((s) => s.roles);

  /* 按过滤文本筛选角色 */
  const filteredRoles = useMemo(() => {
    if (!filterText) return roles;
    const lowerFilter = filterText.toLowerCase();
    return roles.filter(
      (r) =>
        r.name.toLowerCase().includes(lowerFilter) ||
        r.role.toLowerCase().includes(lowerFilter),
    );
  }, [roles, filterText]);

  /* 选择角色 */
  const handleSelect = useCallback(
    (role: RoleDefinition) => {
      onSelect(role);
    },
    [onSelect],
  );

  /* 点击外部关闭 */
  const handleWrapperClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
    },
    [],
  );

  if (!visible) return null;

  return (
    <PickerWrapper $visible={visible} onClick={handleWrapperClick}>
      {filteredRoles.length === 0 ? (
        <EmptyState>没有匹配的角色</EmptyState>
      ) : (
        <RoleList>
          {filteredRoles.map((role) => (
            <RoleItem
              key={role.id}
              $active={false}
              onClick={() => handleSelect(role)}
            >
              <RoleIcon>{role.icon ?? '🤖'}</RoleIcon>
              <RoleName>{role.name}</RoleName>
              <RoleDesc>{role.role}</RoleDesc>
            </RoleItem>
          ))}
        </RoleList>
      )}
    </PickerWrapper>
  );
};
