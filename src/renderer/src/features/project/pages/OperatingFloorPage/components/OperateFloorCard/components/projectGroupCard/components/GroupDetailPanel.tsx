// info 项目集详情面板（File-Preview 式：大图标 + 元信息 + 描述 + 绑定项目列表 + 底部三圆钮）
import React from 'react';
import { Spin } from 'antd';
import {
  AppstoreOutlined,
  DeleteOutlined,
  EditOutlined,
  StarFilled,
  StarOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useProjectGroupDetail } from '../../../../../../../apis/project';
import { projectGroupRoleLabel } from '../../../../../../../consts/projectGroupRole';
import { TypeIconBadges } from './TypeIconBadges';
import { TypeBadge } from '../styles';
import {
  DetailDescText,
  DetailFooterRow,
  DetailIconBlock,
  DetailMemberMain,
  DetailMemberName,
  DetailMemberRemark,
  DetailMemberRow,
  DetailMetaRow,
  DetailMetaText,
  DetailName,
  DetailSection,
  RoundAction,
  RoundButton,
  RoundLabel,
} from '../detailStyles';

// info 详情面板入参
interface GroupDetailPanelProps {
  // info 项目集 id（0 表示未选择）
  groupId: number;
  // info 当前置顶态（容器乐观同步的展示源，避免详情接口延迟导致星标回弹）
  isTop: boolean;
  // info 置顶请求进行中
  topLoading: boolean;
  // info 编辑回调
  onEdit: () => void;
  // info 删除回调
  onDelete: () => void;
  // info 切换置顶回调（入参为下一态）
  onToggleTop: (next: 0 | 1) => void;
}

// info 项目集详情面板
export const GroupDetailPanel = ({
  groupId,
  isTop,
  topLoading,
  onEdit,
  onDelete,
  onToggleTop,
}: GroupDetailPanelProps) => {
  // info 拉取项目集详情
  const [{ data, loading }] = useProjectGroupDetail(groupId);
  // info 创建时间格式化
  const createTimeText = data?.createTime
    ? dayjs(data.createTime).format('YYYY-MM-DD HH:mm')
    : '--';

  return (
    <Spin spinning={loading}>
      {/* 大图标 + 名称 + 元信息 */}
      <DetailIconBlock>
        <AppstoreOutlined />
      </DetailIconBlock>
      <DetailName>{data?.name || '--'}</DetailName>
      <DetailMetaRow>
        <DetailMetaText>{data?.members.length ?? 0} 个项目</DetailMetaText>
        <DetailMetaText>·</DetailMetaText>
        <DetailMetaText>创建于 {createTimeText}</DetailMetaText>
      </DetailMetaRow>
      {/* 描述 */}
      <DetailSection>描述</DetailSection>
      <DetailDescText>{data?.description || '暂无描述'}</DetailDescText>
      {/* 绑定项目列表 */}
      <DetailSection>绑定项目（{data?.members.length ?? 0}）</DetailSection>
      {(data?.members.length ?? 0) > 0 ? (
        data?.members.map((member) => (
          <DetailMemberRow key={member.id}>
            {/* 主行：类型徽标 + 项目名 + 角色徽标 */}
            <DetailMemberMain>
              <TypeIconBadges icons={[member.projectType]} />
              <DetailMemberName title={member.projectName}>
                {member.projectName}
              </DetailMemberName>
              <TypeBadge>{projectGroupRoleLabel(member.role)}</TypeBadge>
            </DetailMemberMain>
            {/* 绑定说明 */}
            <DetailMemberRemark>{member.remark}</DetailMemberRemark>
          </DetailMemberRow>
        ))
      ) : (
        <DetailDescText>未绑定项目</DetailDescText>
      )}
      {/* 底部三圆钮：编辑 / 删除 / 置顶 */}
      <DetailFooterRow>
        <RoundAction>
          <RoundButton onClick={onEdit} icon={<EditOutlined />} />
          <RoundLabel>编辑</RoundLabel>
        </RoundAction>
        <RoundAction>
          <RoundButton $danger onClick={onDelete} icon={<DeleteOutlined />} />
          <RoundLabel>删除</RoundLabel>
        </RoundAction>
        <RoundAction>
          <RoundButton
            loading={topLoading}
            onClick={() => onToggleTop(isTop ? 0 : 1)}
            icon={isTop ? <StarFilled /> : <StarOutlined />}
          />
          <RoundLabel>{isTop ? '取消置顶' : '置顶'}</RoundLabel>
        </RoundAction>
      </DetailFooterRow>
    </Spin>
  );
};
