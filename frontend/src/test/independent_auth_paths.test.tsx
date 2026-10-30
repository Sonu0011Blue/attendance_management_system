import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Login from '../pages/auth/Login';
import { authApi, mfaApi } from '../lib/api';
import { AppProvider } from '../store/AppStore';

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<any>('../lib/api');
  return {
    ...actual,
    authApi: {
      requestOtp: vi.fn(),
      verifyOtp: vi.fn(),
      startAuthenticatorLogin: vi.fn(),
      getCurrentUser: vi.fn(),
    },
    mfaApi: {
      verifyLogin: vi.fn(),
      getStatus: vi.fn(),
      startEnroll: vi.fn(),
      confirmEnroll: vi.fn(),
      getDevCode: vi.fn(),
    },
  };
});

describe('Independent Sign-In Paths & MFA Enrollment Separation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('Path A: Email OTP verification completes sign-in directly without authenticator challenge', async () => {
    vi.mocked(authApi.requestOtp).mockResolvedValue({
      ok: true,
      data: { success: true, message: 'OTP sent', expires_in_seconds: 300 },
      error: null,
    });

    vi.mocked(authApi.verifyOtp).mockResolvedValue({
      ok: true,
      data: {
        success: true,
        mfa_required: false,
        token: 'auth-token-12345',
        user: {
          id: 3,
          email: 'demo.hod@example.test',
          full_name: 'Dr. Anita Deshmukh',
          role: 'HOD',
          department: 1,
          is_active: true,
        },
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppProvider>
          <Login />
        </AppProvider>
      </MemoryRouter>
    );

    // Initial screen has Email OTP selected
    expect(screen.getByRole('button', { name: /send email code/i })).toBeTruthy();

    // Fill email and request OTP
    const emailInput = screen.getByLabelText(/college email address/i);
    fireEvent.change(emailInput, { target: { value: 'demo.hod@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: /send email code/i }));

    // Reaches Enter Verification Code screen
    await waitFor(() => {
      expect(screen.getByText(/enter verification code/i)).toBeTruthy();
      expect(screen.getByText(/back to sign-in methods/i)).toBeTruthy();
    });

    // Enter 6-digit OTP
    const inputs = screen.getAllByLabelText(/digit \d/i);
    expect(inputs).toHaveLength(6);
    fireEvent.change(inputs[0], { target: { value: '123456' } });

    // Submit verification
    fireEvent.click(screen.getByRole('button', { name: /verify and sign in/i }));

    // Invariant: authApi.verifyOtp called, and NO authenticator challenge appears!
    await waitFor(() => {
      expect(authApi.verifyOtp).toHaveBeenCalledWith('demo.hod@example.test', '123456');
      expect(screen.queryByText(/enter authenticator code/i)).toBeNull();
    });
  });

  it('Path B: Authenticator sign-in completes with password + TOTP without sending email OTP', async () => {
    vi.mocked(authApi.startAuthenticatorLogin).mockResolvedValue({
      ok: true,
      data: {
        success: true,
        mfa_required: true,
        mfa_ticket: 'ticket-hod-xyz',
        message: 'Password verified',
      },
      error: null,
    });

    vi.mocked(mfaApi.verifyLogin).mockResolvedValue({
      ok: true,
      data: {
        success: true,
        token: 'auth-token-authenticator-888',
        user: {
          id: 3,
          email: 'demo.hod@example.test',
          full_name: 'Dr. Anita Deshmukh',
          role: 'HOD',
          department: 1,
          is_active: true,
        },
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppProvider>
          <Login />
        </AppProvider>
      </MemoryRouter>
    );

    // Switch to Authenticator tab
    const authTab = screen.getByRole('button', { name: /^authenticator$/i });
    fireEvent.click(authTab);

    expect(screen.getByLabelText(/institutional password/i)).toBeTruthy();

    // Fill credentials
    const emailInput = screen.getByLabelText(/college email address/i);
    fireEvent.change(emailInput, { target: { value: 'demo.hod@example.test' } });
    const passInput = screen.getByLabelText(/institutional password/i);
    fireEvent.change(passInput, { target: { value: 'Demo@AMS2026!' } });

    // Submit password
    fireEvent.click(screen.getByRole('button', { name: /continue to authenticator/i }));

    // Reaches Enter Authenticator Code screen
    await waitFor(() => {
      expect(screen.getByText(/enter authenticator code/i)).toBeTruthy();
      expect(screen.getByText(/signing in as:/i)).toBeTruthy();
      expect(screen.getByText(/back to sign-in methods/i)).toBeTruthy();
    });

    // Invariant: ZERO email OTP requests made!
    expect(authApi.requestOtp).not.toHaveBeenCalled();

    // Enter 6-digit TOTP
    const totpInputs = screen.getAllByLabelText(/authenticator digit \d/i);
    expect(totpInputs).toHaveLength(6);
    fireEvent.change(totpInputs[0], { target: { value: '654321' } });

    // Submit TOTP
    fireEvent.click(screen.getByRole('button', { name: /verify and sign in/i }));

    await waitFor(() => {
      expect(mfaApi.verifyLogin).toHaveBeenCalledWith({
        mfa_ticket: 'ticket-hod-xyz',
        code: '654321',
      });
    });
  });

  it('Unenrolled account using Authenticator path receives clear guidance to use Email OTP', async () => {
    vi.mocked(authApi.startAuthenticatorLogin).mockResolvedValue({
      ok: false,
      data: null,
      error: {
        code: 'MFA_NOT_ENROLLED',
        message: 'Authenticator MFA is not enabled for this account. Please sign in with Email OTP.',
      },
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppProvider>
          <Login />
        </AppProvider>
      </MemoryRouter>
    );

    // Switch to Authenticator tab
    fireEvent.click(screen.getByRole('button', { name: /^authenticator$/i }));

    fireEvent.change(screen.getByLabelText(/college email address/i), {
      target: { value: 'demo.nomfa@example.test' },
    });
    fireEvent.change(screen.getByLabelText(/institutional password/i), {
      target: { value: 'Demo@AMS2026!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /continue to authenticator/i }));

    await waitFor(() => {
      expect(authApi.startAuthenticatorLogin).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(screen.getByText(/authenticator mfa is not enabled for this account/i)).toBeTruthy();
      expect(screen.getByRole('button', { name: /switch to email otp/i })).toBeTruthy();
    });
  });
});
