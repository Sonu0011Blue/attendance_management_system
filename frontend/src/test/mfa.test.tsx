import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MfaSettingsModal } from '../components/MfaSettingsModal';
import { mfaApi } from '../lib/api';

describe('MFA Authenticator Frontend Invariants', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders disabled status when user has not enrolled in MFA', async () => {
    vi.spyOn(mfaApi, 'getStatus').mockResolvedValue({
      ok: true,
      data: {
        success: true,
        is_enabled: false,
        has_pending: false,
        recovery_codes_remaining: 0,
      },
      error: null,
    });

    render(<MfaSettingsModal open={true} onClose={() => {}} />);

    expect(await screen.findByText('Authenticator Disabled')).toBeDefined();
    expect(screen.getByText('Set Up Authenticator App')).toBeDefined();
  });

  it('renders protected status when user has active MFA', async () => {
    vi.spyOn(mfaApi, 'getStatus').mockResolvedValue({
      ok: true,
      data: {
        success: true,
        is_enabled: true,
        has_pending: false,
        recovery_codes_remaining: 8,
      },
      error: null,
    });

    render(<MfaSettingsModal open={true} onClose={() => {}} />);

    expect(await screen.findByText('Authenticator Active')).toBeDefined();
    expect(screen.getByText('Disable Authenticator')).toBeDefined();
    expect(screen.getByText('8')).toBeDefined();
  });

  it('starts enrollment and renders setup QR / manual key', async () => {
    vi.spyOn(mfaApi, 'getStatus').mockResolvedValue({
      ok: true,
      data: { is_enabled: false, has_pending: false, recovery_codes_remaining: 0, success: true },
      error: null,
    });

    vi.spyOn(mfaApi, 'startEnroll').mockResolvedValue({
      ok: true,
      data: {
        success: true,
        secret: 'TESTSECRETKEY32CHARS',
        provisioning_uri: 'otpauth://totp/GCOEK%20AMS:test@gcoek.ac.in?secret=TESTSECRETKEY32CHARS',
        expires_in_seconds: 900,
      },
      error: null,
    });

    render(<MfaSettingsModal open={true} onClose={() => {}} />);

    const setupBtn = await screen.findByText('Set Up Authenticator App');
    fireEvent.click(setupBtn);

    expect(await screen.findByText('TESTSECRETKEY32CHARS')).toBeDefined();
    expect(screen.getByText('Activate Authenticator')).toBeDefined();
  });

  it('successful enrollment displays recovery codes', async () => {
    vi.spyOn(mfaApi, 'getStatus').mockResolvedValue({
      ok: true,
      data: { is_enabled: false, has_pending: false, recovery_codes_remaining: 0, success: true },
      error: null,
    });

    vi.spyOn(mfaApi, 'startEnroll').mockResolvedValue({
      ok: true,
      data: {
        success: true,
        secret: 'TESTSECRETKEY32CHARS',
        provisioning_uri: 'otpauth://totp/GCOEK%20AMS:test@gcoek.ac.in?secret=TESTSECRETKEY32CHARS',
        expires_in_seconds: 900,
      },
      error: null,
    });

    vi.spyOn(mfaApi, 'confirmEnroll').mockResolvedValue({
      ok: true,
      data: {
        success: true,
        message: 'Activated',
        recovery_codes: ['AAAA-1111', 'BBBB-2222', 'CCCC-3333', 'DDDD-4444'],
      },
      error: null,
    });

    render(<MfaSettingsModal open={true} onClose={() => {}} />);

    const setupBtn = await screen.findByText('Set Up Authenticator App');
    fireEvent.click(setupBtn);

    await screen.findByText('TESTSECRETKEY32CHARS');

    // Fill 6 digits
    const boxes = screen.getAllByRole('textbox');
    for (let i = 0; i < 6; i++) {
      fireEvent.change(boxes[i], { target: { value: '1' } });
    }

    const activateBtn = screen.getByText('Activate Authenticator');
    fireEvent.click(activateBtn);

    expect(await screen.findByText('Authenticator Setup Complete!')).toBeDefined();
    expect(screen.getByText('AAAA-1111')).toBeDefined();
    expect(screen.getByText('BBBB-2222')).toBeDefined();
  });
});
