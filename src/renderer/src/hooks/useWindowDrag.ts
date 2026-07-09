import { useDispatch } from 'react-redux';
import { DefIcon } from '../reducers/apps';

type WindowDragProps = {
  containerId: string;
  windowApp: DefIcon;
};

type WindowDragDataReturn = {
  windowApp: DefIcon;
};

type WindowDragDataActionsReturn = {
  toolDrag: (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => void;
  toolClick: () => void;
};

type WindowDragReturn = [WindowDragDataReturn, WindowDragDataActionsReturn];

export const useWindowDrag = ({
  containerId,
  windowApp,
}: WindowDragProps): WindowDragReturn => {
  const dispatch = useDispatch();

  let posP = [0, 0],
    dimP = [0, 0],
    posM = [0, 0],
    wnapp: HTMLElement | null = null;

  let op: string | number | undefined = 0;
  let vec = ['0', '0'];

  const toolClick = () => {
    dispatch({
      type: windowApp.action,
      payload: 'front',
    });
  };

  const toolDrag = (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
    if (windowApp.size === 'full') {
      return;
    }

    e = e || window.event;
    e.preventDefault();
    posM = [e.clientY, e.clientX];

    op = e.currentTarget.dataset.op ?? 0;
    vec = e.currentTarget.dataset?.vec?.split(',') ?? ['0', '0'];

    wnapp = document.querySelector(`#${containerId}`);

    if (wnapp) {
      wnapp.classList.add('notrans');
      wnapp.classList.add('z9900');
      posP = [wnapp.offsetTop, wnapp.offsetLeft];
      dimP = [
        parseFloat(window.getComputedStyle(wnapp).height.replaceAll('px', '')),
        parseFloat(window.getComputedStyle(wnapp).width.replaceAll('px', '')),
      ];
    }

    document.onmouseup = closeDrag;
    document.onmousemove = eleDrag;
  };

  const setPos = (pos0: number, pos1: number) => {
    if (!wnapp) {
      return;
    }
    wnapp.style.top = pos0 + 'px';
    wnapp.style.left = pos1 + 'px';
  };

  const setDim = (dim0: number, dim1: number) => {
    if (!wnapp) {
      return;
    }
    wnapp.style.height = dim0 + 'px';
    wnapp.style.width = dim1 + 'px';
  };

  const eleDrag = (e: MouseEvent) => {
    e = e || window.event;
    e.preventDefault();

    let pos0 = posP[0] + e.clientY - posM[0],
      pos1 = posP[1] + e.clientX - posM[1],
      dim0 = dimP[0] + +vec[0] * (e.clientY - posM[0]),
      dim1 = dimP[1] + +vec[1] * (e.clientX - posM[1]);

    if (op == 0) {
      setPos(pos0, pos1);
    } else {
      dim0 = Math.max(dim0, 320);
      dim1 = Math.max(dim1, 320);
      pos0 = posP[0] + Math.min(+vec[0], 0) * (dim0 - dimP[0]);
      pos1 = posP[1] + Math.min(+vec[1], 0) * (dim1 - dimP[1]);
      setPos(pos0, pos1);
      setDim(dim0, dim1);
    }
  };

  const closeDrag = () => {
    if (!wnapp) {
      return;
    }
    document.onmouseup = null;
    document.onmousemove = null;

    wnapp.classList.remove('notrans');
    wnapp.classList.remove('z9900');

    const action = {
      type: windowApp.action,
      payload: 'resize',
      dim: {
        width: window.getComputedStyle(wnapp).width,
        height: window.getComputedStyle(wnapp).height,
        top: window.getComputedStyle(wnapp).top,
        left: window.getComputedStyle(wnapp).left,
      },
    };

    dispatch(action);
  };

  return [
    {
      windowApp,
    },
    {
      toolDrag,
      toolClick,
    },
  ];
};
