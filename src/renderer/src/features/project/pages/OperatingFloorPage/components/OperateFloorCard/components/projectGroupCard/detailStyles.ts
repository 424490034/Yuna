// info 项目集详情面板样式（File-Preview 式）
import styled from 'styled-components';
import { Button } from 'antd';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';

// info 详情面板大图标块
export const DetailIconBlock = styled.div`
  width: 88px;
  height: 88px;
  margin: 8px auto 16px;
  border-radius: 16px;
  background: ${Color.PrimaryLight};
  color: ${Color.Primary};
  font-size: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
`;

// info 详情名称（居中可换行）
export const DetailName = styled.div`
  text-align: center;
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  word-break: break-all;
`;

// info 详情元信息行（成员数 · 创建时间）
export const DetailMetaRow = styled.div`
  display: flex;
  justify-content: center;
  gap: 8px;
  margin-top: 6px;
`;

// info 详情元信息文本
export const DetailMetaText = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

// info 详情区块标题
export const DetailSection = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  margin: 18px 0 8px;
`;

// info 详情描述块
export const DetailDescText = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  line-height: 1.6;
  background: ${Color.Background};
  border-radius: 8px;
  padding: 10px 12px;
  word-break: break-all;
`;

// info 详情成员行
export const DetailMemberRow = styled.div`
  padding: 10px 0;

  & + & {
    border-top: 1px solid ${Color.BorderColorTwo};
  }
`;

// info 详情成员主行（类型徽标 + 名称 + 角色）
export const DetailMemberMain = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 详情成员项目名
export const DetailMemberName = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

// info 详情成员说明（两行截断）
export const DetailMemberRemark = styled.div`
  margin-top: 4px;
  padding-left: 30px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
`;

// info 详情底部操作行
export const DetailFooterRow = styled.div`
  display: flex;
  justify-content: space-around;
  margin-top: 24px;
  padding-top: 16px;
  border-top: 1px solid ${Color.BorderColorTwo};
`;

// info 详情圆钮列（圆形图标钮 + 下方标签）
export const RoundAction = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
`;

// info 圆形图标按钮（danger 红底；请求期禁用）
export const RoundButton = styled(Button)<{ $danger?: boolean }>`
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: ${(props) => (props.$danger ? Color.Error : Color.Primary)} !important;
  color: ${Color.White} !important;
  border: none !important;
  box-shadow: none !important;
`;

// info 圆钮标签
export const RoundLabel = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;
