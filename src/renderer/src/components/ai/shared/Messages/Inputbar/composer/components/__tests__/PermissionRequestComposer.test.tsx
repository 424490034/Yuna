import { render, screen, fireEvent, act } from '@testing-library/react';
import { PermissionRequestComposer } from '../PermissionRequestComposer';

describe('PermissionRequestComposer', () => {
  it('should render null when no pending approval', () => {
    const { container } = render(
      <PermissionRequestComposer pendingApproval={null} onRespond={jest.fn()} />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('should render approval UI when pending approval exists', () => {
    render(
      <PermissionRequestComposer
        pendingApproval={{ toolName: 'read', toolCallId: 'call-1', serverName: 'yuna-tools' }}
        onRespond={jest.fn()}
      />,
    );
    expect(screen.getByText(/read/)).toBeInTheDocument();
  });

  it('should call onRespond with approve on approve click', async () => {
    const onRespond = jest.fn(async () => undefined);
    render(
      <PermissionRequestComposer
        pendingApproval={{ toolName: 'read', toolCallId: 'call-1', serverName: 'yuna-tools' }}
        onRespond={onRespond}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByText('允许执行 ↵'));
    });
    expect(onRespond).toHaveBeenCalledWith('call-1', 'approve');
  });

  it('should call onRespond with deny on deny click', async () => {
    const onRespond = jest.fn(async () => undefined);
    render(
      <PermissionRequestComposer
        pendingApproval={{ toolName: 'read', toolCallId: 'call-1', serverName: 'yuna-tools' }}
        onRespond={onRespond}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByText('拒绝执行 ESC'));
    });
    expect(onRespond).toHaveBeenCalledWith('call-1', 'deny');
  });
});
