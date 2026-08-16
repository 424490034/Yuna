import { render, screen, fireEvent } from '@testing-library/react';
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

  it('should call onRespond with approve on approve click', () => {
    const onRespond = jest.fn(async () => undefined);
    render(
      <PermissionRequestComposer
        pendingApproval={{ toolName: 'read', toolCallId: 'call-1', serverName: 'yuna-tools' }}
        onRespond={onRespond}
      />,
    );
    fireEvent.click(screen.getByText(/允\s*许/));
    expect(onRespond).toHaveBeenCalledWith('call-1', 'approve');
  });
});