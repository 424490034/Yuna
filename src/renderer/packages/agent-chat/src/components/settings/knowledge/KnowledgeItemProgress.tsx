// info 知识项实时索引进度展示
import { Progress } from 'antd';
import type { KnowledgeJobProgress } from '../../../apis/knowledgeTypes';

/** 进度入参 */
interface KnowledgeItemProgressProps {
  /** 进度数据 */
  progress: KnowledgeJobProgress;
}

/** 知识项进度条 */
export function KnowledgeItemProgress(props: KnowledgeItemProgressProps) {
  const { progress } = props;
  if (progress.progress >= 100 || progress.status === 'completed' || progress.status === 'failed') {
    return null;
  }
  return (
    <div className="ref-kb-item-progress">
      <Progress
        percent={progress.progress}
        size="small"
        format={(percent) => progress.message || `${percent}%`}
      />
    </div>
  );
}
