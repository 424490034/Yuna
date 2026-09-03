// info 分页查询项目集列表 handler（含 memberCount/typeIcons 聚合）

import { LogicFuncProps } from '../../../router';
import { BasicsProjectGroup } from '../../../store/project/basicsProjectGroup';
import {
  QueryProjectGroupRequest,
  QueryProjectGroupResponse,
} from '../../../types/project/groupTypes';

type QueryProjectGroupProps = LogicFuncProps<
  QueryProjectGroupResponse,
  QueryProjectGroupRequest
>;

export default async function (requestData: QueryProjectGroupProps) {
  const {
    requestBody: { body },
  } = requestData;

  // info 透传分页与 keyword 到 store 层聚合查询
  return await BasicsProjectGroup.query(body);
}
