// info 项目集组件共享样式（对齐 DESIGN.md：Linear 配方，hairline 边框 + 无重投影）
import styled from 'styled-components';
import { Form } from 'antd';
import { WhiteColor } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';

// info 压缩间距的表单项（styled 包装 antd Form.Item）
const FormItem = Form.Item;

// info 卡片容器（白底 + 8px 圆角 + hairline 边框，hover 边框过渡主色）
export const GroupCardWrapper = styled.div`
  background: ${WhiteColor.White};
  border: 1px solid ${WhiteColor.BorderColorTwo};
  border-radius: 8px;
  padding: 16px;
  cursor: pointer;
  transition:
    border-color 0.2s ease-out,
    transform 0.2s ease-out;

  // info hover 边框过渡主色 + 轻微上浮（仅 transform/opacity）
  &:hover {
    border-color: rgba(44, 104, 255, 0.4);
    transform: translateY(-2px);

    // info hover 时显现操作区
    .group-card-actions {
      opacity: 1;
    }
  }
`;

// info 卡片顶部行：图标块 + 操作区
export const CardTopRow = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 12px;
`;

// info 项目集图标块（40px 圆角方形，主色浅底）
export const GroupIconBlock = styled.div`
  width: 40px;
  height: 40px;
  border-radius: 8px;
  background: ${WhiteColor.PrimaryLight};
  color: ${WhiteColor.Primary};
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
`;

// info 卡片操作区（编辑/删除，hover 显现）
export const CardActions = styled.div`
  display: flex;
  gap: 8px;
  opacity: 0;
  transition: opacity 0.2s ease-out;
  color: ${WhiteColor.TextSecondary};

  // info 操作图标可点击
  .action-item {
    cursor: pointer;

    &:hover {
      color: ${WhiteColor.Primary};
    }
  }
`;

// info 卡片名称（单行截断）
export const GroupName = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.TextColor};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 卡片描述（最多两行截断）
export const GroupDesc = styled.div`
  margin-top: 6px;
  font-size: ${FontSize.Small};
  color: ${WhiteColor.TextSecondary};
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  min-height: 20px;
`;

// info 卡片底部行：成员计数
export const CardBottomRow = styled.div`
  margin-top: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

// info 成员计数文字
export const MemberCountText = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.TextDesc};
`;

// info 类型徽标（角色/项目类型 pill）
export const TypeBadge = styled.span`
  display: inline-block;
  padding: 1px 8px;
  border-radius: 10px;
  background: ${WhiteColor.PrimaryLight};
  color: ${WhiteColor.Primary};
  font-size: ${FontSize.XSmall};
  margin-left: 4px;
`;

// info 新建入口卡片（虚线边框）
export const CreateCard = styled(GroupCardWrapper)`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 140px;
  border-style: dashed;
  border-color: ${WhiteColor.BorderColor};
  color: ${WhiteColor.TextSecondary};

  // info hover 边框与文字变主色
  &:hover {
    border-color: ${WhiteColor.Primary};
    color: ${WhiteColor.Primary};
    transform: none;
  }
`;

// info 成员行（详情抽屉）
export const MemberRow = styled.div`
  padding: 10px 0;
  border-bottom: 1px solid ${WhiteColor.BorderColorTwo};

  // info 最后一行去底边
  &:last-child {
    border-bottom: none;
  }
`;

// info 成员行主信息（图标 + 项目名 + 角色）
export const MemberMainRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 成员项目名
export const MemberName = styled.span`
  font-size: ${FontSize.Small};
  color: ${WhiteColor.TextPrimary};
  font-weight: ${FontWeight.Medium};
`;

// info 成员绑定说明
export const MemberRemark = styled.div`
  margin-top: 4px;
  padding-left: 30px;
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.TextSecondary};
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
`;

// info 区块标题（抽屉内分组）
export const SectionTitle = styled.div`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.TextColor};
  margin: 12px 0 4px;
`;

// info 纯文本展示（描述/空态提示）
export const PlainText = styled.div`
  font-size: ${FontSize.Small};
  color: ${WhiteColor.TextSecondary};
`;

// info 折叠成员卡片行（编辑抽屉）
export const CollapsedMemberRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border: 1px solid ${WhiteColor.BorderColorTwo};
  border-radius: 6px;
  margin-bottom: 8px;
  background: ${WhiteColor.CardBg};
`;

// info 折叠行左侧（项目名 + 角色）
export const CollapsedLeft = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  color: ${WhiteColor.TextPrimary};
  font-size: ${FontSize.Small};
`;

// info 折叠行右侧操作（展开/删除）
export const CollapsedActions = styled.div`
  display: flex;
  gap: 10px;
  color: ${WhiteColor.TextSecondary};

  // info 操作图标可点击
  .action-item {
    cursor: pointer;

    &:hover {
      color: ${WhiteColor.Primary};
    }
  }
`;

// info 展开态成员编辑卡片
export const ExpandedMemberCard = styled.div`
  border: 1px solid ${WhiteColor.BorderColorTwo};
  border-radius: 6px;
  padding: 12px;
  margin-bottom: 8px;
`;

// info 添加成员虚线按钮行
export const AddMemberRow = styled.div`
  width: 100%;
  padding: 8px 0;
  text-align: center;
  border: 1px dashed ${WhiteColor.BorderColor};
  border-radius: 6px;
  color: ${WhiteColor.TextSecondary};
  cursor: pointer;
  font-size: ${FontSize.Small};
  transition:
    border-color 0.2s ease-out,
    color 0.2s ease-out;

  // info hover 主色
  &:hover {
    border-color: ${WhiteColor.Primary};
    color: ${WhiteColor.Primary};
  }
`;

// info 危险操作图标色
export const DangerIcon = styled.span`
  color: ${WhiteColor.Error};
`;

// info 面板标题（项目集名称 / 新建项目集）
export const PanelTitle = styled.div`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.TextColor};
  margin-bottom: 8px;
`;

// info 面板底部操作行（详情态：编辑/删除；编辑态：保存/取消）
export const PanelFooterRow = styled.div`
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid ${WhiteColor.BorderColorTwo};
  display: flex;
  justify-content: flex-end;
  gap: 12px;
`;

// info 待补说明警示徽标
export const WarnBadge = styled.span`
  display: inline-block;
  padding: 1px 8px;
  border-radius: 10px;
  background: rgba(255, 77, 79, 0.1);
  color: ${WhiteColor.Error};
  font-size: ${FontSize.XSmall};
  margin-left: 4px;
`;

// info 展开卡片右下操作行
export const CardActionRow = styled.div`
  text-align: right;
  display: flex;
  justify-content: flex-end;
  gap: 8px;
`;

// info 弹窗底部操作区
export const FooterRow = styled.div`
  margin-top: 16px;
  display: flex;
  justify-content: flex-end;
  gap: 12px;
`;

// info 展开成员卡片内的表单项（压缩纵向间距）
export const MemberFormItem = styled(FormItem)`
  margin-bottom: 8px;
`;
