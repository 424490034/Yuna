// info 项目集编辑面板共享样式（成员编辑器 + 角色徽标 + 面板结构）
import styled from 'styled-components';
import { Form } from 'antd';
import { WhiteColor } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';

// info 压缩间距的表单项（styled 包装 antd Form.Item）
const FormItem = Form.Item;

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

// info 区块标题（抽屉内分组）
export const SectionTitle = styled.div`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.TextColor};
  margin: 12px 0 4px;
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

// info 面板标题（项目集名称 / 新建项目集）
export const PanelTitle = styled.div`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.TextColor};
  margin-bottom: 8px;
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
