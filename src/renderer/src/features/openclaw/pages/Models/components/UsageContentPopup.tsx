/**
 * 使用内容弹框组件
 */
import { Modal } from '../../../../../components/Modal';
import { Button } from '../../../components/ui/button';
import { PopupContent, PreformattedContent } from '../ModelsStyles';

interface UsageContentPopupProps {
  open: boolean;
  content: string;
  onClose: () => void;
}

export function UsageContentPopup({
  open,
  content,
  onClose,
}: UsageContentPopupProps) {
  return (
    <Modal
      open={open}
      title="内容详情"
      footer={
        <Button
          onClick={onClose}
          className="h-9 text-[13px] font-medium rounded-full px-4 shadow-none"
        >
          关闭
        </Button>
      }
      onCancel={onClose}
    >
      <PopupContent>
        <PreformattedContent>
          {content}
        </PreformattedContent>
      </PopupContent>
    </Modal>
  );
}
