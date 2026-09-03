// info 项目集详情面板（右侧面板详情态：基本信息 + 已绑定项目列表 + 编辑/删除操作）
import React from 'react';
import { Button, Spin } from 'antd';
import { useProjectGroupDetail } from '../../../../../../../apis/project';
import { projectGroupRoleLabel } from '../../../../../../../consts/projectGroupRole';
import {
  MemberMainRow,
  MemberName,
  MemberRemark,
  MemberRow,
  PanelFooterRow,
  PlainText,
  SectionTitle,
  TypeBadge,
} from '../styles';

// info 详情面板入参
interface GroupDetailPanelProps {
  // info 项目集 id（0 表示未选择）
  groupId: number;
  // info 编辑回调（面板切换到编辑态）
  onEdit: () => void;
  // info 删除回调
  onDelete: () => void;
}

/** 项目集详情面板 */
export const GroupDetailPanel = ({
  groupId,
  onEdit,
  onDelete,
}: GroupDetailPanelProps) => {
  // info 拉取项目集详情（成员含项目摘要）
  const [{ data, loading }] = useProjectGroupDetail(groupId);

  return (
    <Spin spinning={loading}>
      {/* 基本信息 */}
      <SectionTitle>描述</SectionTitle>
      <PlainText>{data?.description || '暂无描述'}</PlainText>
      {/* 已绑定项目列表 */}
      <SectionTitle>已绑定项目（{data?.members.length ?? 0}）</SectionTitle>
      {(data?.members.length ?? 0) > 0 ? (
        data?.members.map((member) => (
          <MemberRow key={member.id}>
            {/* 项目名 + 角色徽标 */}
            <MemberMainRow>
              <MemberName>{member.projectName}</MemberName>
              <TypeBadge>{projectGroupRoleLabel(member.role)}</TypeBadge>
            </MemberMainRow>
            {/* 绑定说明 */}
            <MemberRemark>{member.remark}</MemberRemark>
          </MemberRow>
        ))
      ) : (
        // info 空态提示
        <PlainText>未绑定项目</PlainText>
      )}
      {/* 底部操作行：编辑 / 删除 */}
      <PanelFooterRow>
        <Button onClick={onDelete} danger>
          删除
        </Button>
        <Button type="primary" onClick={onEdit}>
          编辑
        </Button>
      </PanelFooterRow>
    </Spin>
  );
};
