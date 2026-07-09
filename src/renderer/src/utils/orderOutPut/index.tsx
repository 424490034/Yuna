import { OrderRunStatusKeys } from '../../consts/order';

type OutPutOrderProps = {
  select: string;
  callback: (status: OrderRunStatusKeys) => void;
};

type UpdateOut = {
  isWarning: boolean;
  isError: boolean;
  str: string;
};

export class OutPutOrder {
  domDiv: string | null = null;
  callback: ((status: OrderRunStatusKeys) => void) | null = null;
  constructor(props: OutPutOrderProps) {
    const { select, callback } = props;
    this.domDiv = select;
    this.callback = callback;
  }
  toMessage = (code: string) => {
    if (code) {
      if (code.indexOf('子进程退出') !== -1) {
        if (code.indexOf('运行成功') !== -1) {
          // globalMessage('仓库拉取执行成功', code, iconImg, () => {});
          if (this.callback) {
            this.callback(OrderRunStatusKeys.Success);
          }
        } else {
          // globalMessage('仓库拉取执行失败', code, iconImg, () => {});
          if (this.callback) {
            this.callback(OrderRunStatusKeys.Error);
          }
        }
      }
    }
  };
  outputStr = (data: string, child: string, isClose = false) => {
    if (isClose) {
      this.addStr(data);
      this.toMessage(data);
    } else {
      // 默认更新
      this.addStr('\n' + data);
    }
  };
  addStr = (dataStr: string) => {
    if (dataStr.toLocaleUpperCase().indexOf('WARNING') !== -1) {
      this.updateOut({
        isWarning: true,
        isError: false,
        str: dataStr,
      });
    } else if (dataStr.toLocaleUpperCase().indexOf('ERROR') !== -1) {
      this.updateOut({
        isWarning: false,
        isError: true,
        str: dataStr,
      });
    } else {
      this.updateOut({
        isWarning: false,
        isError: false,
        str: dataStr,
      });
    }
  };
  clearOut = () => {
    const divDom: HTMLElement = document.querySelector(
      this.domDiv as string
    ) as HTMLElement;
    if (!divDom) {
      return;
    }
    divDom.innerHTML = '';
  };
  updateOut = (data: UpdateOut) => {
    const divDom: HTMLElement = document.querySelector(
      this.domDiv as string
    ) as HTMLElement;
    if (!divDom) {
      return;
    }
    const { isWarning, isError, str } = data;
    let bodyClass = 'terminal_right_body';
    if (isWarning) {
      bodyClass = 'terminal_right_body_warring';
    } else if (isError) {
      bodyClass = 'terminal_right_body_error';
    }
    const spanDom = `
              <div class="${bodyClass}"><pre>${str}</pre></div>
              </div>
            `;
    // 基础div拼装
    const div = document.createElement('div');
    div.innerHTML = spanDom;
    div.className = 'terminal_basics_div';
    divDom?.appendChild(div);
    divDom.scrollTop = divDom?.scrollHeight;
  };
}
