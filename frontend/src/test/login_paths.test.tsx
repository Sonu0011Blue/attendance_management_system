import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Login from '../pages/auth/Login';
import { AppProvider } from '../store/AppStore';
import { authApi } from '../lib/api';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <AppProvider>
      <MemoryRouter>
        {ui}
      </MemoryRouter>
    </AppProvider>
  );
}

describe('AMS Authentication Redesign: Two Separate Login Paths', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders both options with an OR separator on initial load', () => {
    renderWithProviders(<Login />);

    expect(screen.getByRole('button', { name: /^Email OTP$/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /^Authenticator$/i })).toBeDefined();
    expect(screen.getByText('OR')).toBeDefined();
    expect(screen.getByRole('button', { name: /Send email code/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Sign in with Authenticator/i })).toBeDefined();
  });

  it('primary option: executes Email OTP journey without asking for password', async () => {
    const requestOtpSpy = vi.spyOn(authApi, 'requestOtp').mockResolvedValue({
      ok: true,
      data: { success: true, message: 'OTP sent', expires_in_seconds: 600 },
      error: null,
    });
    const startAuthSpy = vi.spyOn(authApi, 'startAuthenticatorLogin');

    renderWithProviders(<Login />);

    // Switch to Email OTP tab
    fireEvent.click(screen.getByRole('button', { name: /^Email OTP$/i }));

    const emailInput = screen.getByLabelText(/College email address/i);
    fireEvent.change(emailInput, { target: { value: 'demo.nomfa@example.test' } });

    const sendCodeBtn = screen.getByRole('button', { name: /Send email code/i });
    fireEvent.click(sendCodeBtn);

    await waitFor(() => {
      expect(requestOtpSpy).toHaveBeenCalledWith('demo.nomfa@example.test');
    });

    // Invariant: password/authenticator was NEVER called
    expect(startAuthSpy).not.toHaveBeenCalled();

    // Screen transitions to email OTP verification
    expect(await screen.findByText(/Enter Verification Code/i)).toBeDefined();
    expect(screen.queryByLabelText(/Institutional password/i)).toBeNull();
  });

  it('secondary option: executes Authenticator journey with password first factor and ZERO email OTP', async () => {
    const requestOtpSpy = vi.spyOn(authApi, 'requestOtp');
    const startAuthSpy = vi.spyOn(authApi, 'startAuthenticatorLogin').mockResolvedValue({
      ok: true,
      data: {
        success: true,
        mfa_required: true,
        mfa_ticket: 'test-challenge-ticket-12345',
        message: 'Password verified',
      },
      error: null,
    });

    renderWithProviders(<Login />);

    // Click "Sign in with Authenticator"
    fireEvent.click(screen.getByRole('button', { name: /Sign in with Authenticator/i }));

    // Password field is now visible
    expect(screen.getByLabelText(/Institutional password/i)).toBeDefined();

    const emailInput = screen.getByLabelText(/College email address/i);
    fireEvent.change(emailInput, { target: { value: 'demo.faculty@example.test' } });

    const passwordInput = screen.getByPlaceholderText(/Enter your institutional password/i);
    fireEvent.change(passwordInput, { target: { value: 'Demo@AMS2026!' } });

    const submitBtn = screen.getByRole('button', { name: /Continue to Authenticator/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(startAuthSpy).toHaveBeenCalledWith('demo.faculty@example.test', 'Demo@AMS2026!');
    });

    // CRITICAL INVARIANT: ZERO email OTP requests made!
    expect(requestOtpSpy).not.toHaveBeenCalled();

    // Transitions directly to Enter Authenticator Code screen
    expect(await screen.findByText(/Enter Authenticator Code/i)).toBeDefined();
    expect(screen.getByText(/verification code from your authenticator app/i)).toBeDefined();
  });

  it('displays clear guidance and switch button when unenrolled user attempts Authenticator path', async () => {
    const startAuthSpy = vi.spyOn(authApi, 'startAuthenticatorLogin').mockResolvedValue({
      ok: false,
      data: null,
      error: {
        code: 'MFA_NOT_ENROLLED',
        message: 'Authenticator MFA is not enabled for this account. Please sign in with Email OTP.',
      },
    });

    renderWithProviders(<Login />);

    // Click "Sign in with Authenticator"
    fireEvent.click(screen.getByRole('button', { name: /Sign in with Authenticator/i }));

    const submitBtn = screen.getByRole('button', { name: /Continue to Authenticator/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(startAuthSpy).toHaveBeenCalled();
    });

    expect(await screen.findByRole('button', { name: /Switch to Email OTP/i })).toBeDefined();
    const matches = screen.getAllByText(/MFA is not enabled for this account/i);
    expect(matches.length).toBeGreaterThan(0);
  });
});

