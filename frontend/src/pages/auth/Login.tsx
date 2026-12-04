import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Eye, EyeOff, KeyRound, Mail, RefreshCw, ShieldCheck, Smartphone, Sparkles } from 'lucide-react';
import type { Role } from '../../types';
import { DEFAULT_INSTITUTION as COLLEGE } from '../../lib/constants';
import { ALLOW_DEMO_SEED, useApp } from '../../store/AppStore';
import { authApi, mfaApi } from '../../lib/api';
import { ROLE_HOME } from '../../components/Shell';
import { Banner, Button, Field, Input, Logo } from '../../components/ui';
import { cn } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { useInstitution } from '../../context/InstitutionContext';

type AuthMethod = 'email-otp' | 'authenticator';
type Step = 'initial' | 'email-otp' | 'mfa-totp';

interface DemoAccount {
  role: Role;
  defaultPass: string;
  label: string;
  mfaEnrolled: boolean;
  description: string;
}

const DEMO_ACCOUNTS: Record<string, DemoAccount> = {
  'demo.faculty@example.test': {
    role: 'faculty',
    defaultPass: 'Demo@AMS2026!',
    label: 'Demo Faculty (MFA Enrolled) · demo.faculty@example.test',
    mfaEnrolled: true,
    description: 'Faculty account enrolled in MFA for testing the Authenticator route.',
  },
  'demo.nomfa@example.test': {
    role: 'faculty',
    defaultPass: 'Demo@AMS2026!',
    label: 'Demo Faculty (Email OTP Only) · demo.nomfa@example.test',
    mfaEnrolled: false,
    description: 'Faculty account without MFA for testing the passwordless Email OTP route.',
  },
  'demo.hod@example.test': {
    role: 'hod',
    defaultPass: 'Demo@AMS2026!',
    label: 'Demo HOD (MFA Enrolled) · demo.hod@example.test',
    mfaEnrolled: true,
    description: 'Head of Department account with MFA for testing approvals and reports.',
  },
  'demo.admin@example.test': {
    role: 'admin',
    defaultPass: 'Demo@AMS2026!',
    label: 'Demo Admin (MFA Enrolled) · demo.admin@example.test',
    mfaEnrolled: true,
    description: 'Administrator account with full institutional privileges.',
  },
  'demo.principal@example.test': {
    role: 'principal',
    defaultPass: 'Demo@AMS2026!',
    label: 'Demo Principal (MFA Enrolled) · demo.principal@example.test',
    mfaEnrolled: true,
    description: 'Principal account with executive oversight across all college departments.',
  },
  'demo.office@example.test': {
    role: 'office',
    defaultPass: 'Demo@AMS2026!',
    label: 'Demo Institute Office (MFA Enrolled) · demo.office@example.test',
    mfaEnrolled: true,
    description: 'Institute Office account for student directory, space allocation, and register operations.',
  },
};

export const normalizeRole = (roleStr: string): Role => {
  const r = (roleStr || '').toLowerCase();
  if (r === 'institute_office' || r === 'office') return 'office';
  if (r === 'principal') return 'principal';
  if (r === 'hod') return 'hod';
  if (r === 'admin') return 'admin';
  return 'faculty';
};

export default function Login() {
  useDocumentTitle('Staff Sign In');
  const {
    institutionName,
    shortName,
    department,
    termLabel,
    footerText,
    logoUrl,
  } = useInstitution();
  const [authMethod, setAuthMethod] = useState<AuthMethod>('email-otp');
  const [step, setStep] = useState<Step>('initial');

  // Form Fields
  const [email, setEmail] = useState('demo.nomfa@example.test');
  const [emailError, setEmailError] = useState('');
  const [password, setPassword] = useState('Demo@AMS2026!');
  const [passwordError, setPasswordError] = useState('');
  const [passwordErrorCode, setPasswordErrorCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Email OTP State
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''));
  const [attempts, setAttempts] = useState(3);
  const [otpError, setOtpError] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  // Authenticator TOTP State
  const [mfaTicket, setMfaTicket] = useState('');
  const [mfaDigits, setMfaDigits] = useState<string[]>(Array(6).fill(''));
  const [mfaError, setMfaError] = useState('');
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [fetchingDevCode, setFetchingDevCode] = useState(false);
  const mfaBoxes = useRef<(HTMLInputElement | null)[]>([]);

  // Shared Submitting & Environment State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isProduction = import.meta.env.PROD || !ALLOW_DEMO_SEED;
  const [backendMode, setBackendMode] = useState<'live' | 'mock'>('live');

  const { signIn } = useApp();
  const navigate = useNavigate();

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  // Validation Helper
  const validateEmail = (val: string): boolean => {
    const v = val.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
      setEmailError('Please enter a valid institutional email address.');
      return false;
    }
    setEmailError('');
    return true;
  };

  const switchAuthMethod = (method: AuthMethod) => {
    setAuthMethod(method);
    setEmailError('');
    setPasswordError('');
    setPasswordErrorCode('');
    if (!isProduction && !email) {
      if (method === 'email-otp') {
        setEmail('demo.nomfa@example.test');
      } else {
        setEmail('demo.faculty@example.test');
        setPassword('Demo@AMS2026!');
      }
    }
  };

  // --------------------------------------------------------------------------
  // PATH 1: Email OTP Login
  // --------------------------------------------------------------------------
  const handleEmailOtpRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!validateEmail(email)) return;

    setIsSubmitting(true);
    setEmailError('');
    const v = email.trim().toLowerCase();
    const res = await authApi.requestOtp(v);
    setIsSubmitting(false);

    if (res.ok) {
      setBackendMode('live');
      setDigits(Array(6).fill(''));
      setOtpError('');
      setAttempts(3);
      setResendIn(res.data?.expires_in_seconds ? 60 : 42);
      setStep('email-otp');
      setTimeout(() => boxes.current[0]?.focus(), 50);
    } else if (res.error?.code === 'NETWORK_ERROR') {
      if (isProduction) {
        setEmailError('Cannot connect to authentication server. Please check your network connection.');
      } else {
        setBackendMode('mock');
        setDigits(Array(6).fill(''));
        setOtpError('');
        setAttempts(3);
        setResendIn(42);
        setStep('email-otp');
        setTimeout(() => boxes.current[0]?.focus(), 50);
      }
    } else {
      setEmailError(res.error?.message || 'Failed to send OTP code.');
    }
  };

  const handleEmailOtpVerify = async (e?: FormEvent) => {
    e?.preventDefault();
    const code = digits.join('');
    if (code.length < 6) {
      setOtpError('Enter all 6 digits of the email OTP.');
      return;
    }

    if (backendMode === 'live') {
      setIsSubmitting(true);
      const res = await authApi.verifyOtp(email, code);
      setIsSubmitting(false);

      if (res.ok) {
        if (res.data?.user) {
          const serverRole = normalizeRole(res.data.user.role);
          signIn(serverRole);
          navigate(ROLE_HOME[serverRole] || '/faculty');
          return;
        }
      }

      if (res.error?.code === 'NETWORK_ERROR') {
        if (isProduction) {
          setOtpError('Cannot reach authentication server. Please verify your connection.');
          return;
        }
      } else {
        const left = attempts - 1;
        setAttempts(left);
        setDigits(Array(6).fill(''));
        boxes.current[0]?.focus();
        setOtpError(res.error?.message || `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} remaining.`);
        return;
      }
    }

    if (isProduction) {
      setOtpError('Invalid authentication session.');
      return;
    }

    // Prototype fallback mode (when backend is offline in development)
    const normEmail = email.trim().toLowerCase();
    const fallbackRole: Role =
      normEmail.includes('principal')
        ? 'principal'
        : normEmail.includes('office')
        ? 'office'
        : normEmail.startsWith('hod') || normEmail.includes('deshmukh')
        ? 'hod'
        : normEmail.startsWith('admin')
        ? 'admin'
        : 'faculty';
    signIn(fallbackRole);
    navigate(ROLE_HOME[fallbackRole] || '/faculty');
  };

  // --------------------------------------------------------------------------
  // PATH 2: Authenticator Sign-in (Password First Factor -> TOTP Second Factor)
  // --------------------------------------------------------------------------
  const handleAuthenticatorStart = async (e: FormEvent) => {
    e.preventDefault();
    if (!validateEmail(email)) return;
    if (!password) {
      setPasswordError('Please enter your institutional password.');
      setPasswordErrorCode('');
      return;
    }
    setPasswordError('');
    setPasswordErrorCode('');
    setIsSubmitting(true);

    const res = await authApi.startAuthenticatorLogin(email, password);
    setIsSubmitting(false);

    if (res.ok && res.data?.mfa_required && res.data?.mfa_ticket) {
      setMfaTicket(res.data.mfa_ticket);
      setMfaDigits(Array(6).fill(''));
      setMfaError('');
      setUseRecoveryCode(false);
      setRecoveryCode('');
      setStep('mfa-totp');
      setTimeout(() => mfaBoxes.current[0]?.focus(), 50);
      return;
    }

    if (res.error?.code === 'MFA_NOT_ENROLLED') {
      setPasswordErrorCode('MFA_NOT_ENROLLED');
      setPasswordError('Authenticator MFA is not enabled for this account. Please sign in with Email OTP.');
    } else if (res.error?.code === 'MFA_ACCOUNT_LOCKED') {
      setPasswordErrorCode('MFA_ACCOUNT_LOCKED');
      setPasswordError('Account temporarily locked due to repeated verification failures. Please wait 15 minutes.');
    } else if (res.error?.code === 'RATE_LIMIT_EXCEEDED') {
      setPasswordErrorCode('RATE_LIMIT_EXCEEDED');
      setPasswordError('Too many failed login attempts. Please wait 15 minutes.');
    } else if (res.error?.code === 'NETWORK_ERROR') {
      if (isProduction) {
        setPasswordError('Cannot reach authentication server. Please check your connection.');
      } else {
        // Prototype fallback for offline demo
        setMfaTicket('demo-ticket-' + Date.now());
        setMfaDigits(Array(6).fill(''));
        setMfaError('');
        setStep('mfa-totp');
        setTimeout(() => mfaBoxes.current[0]?.focus(), 50);
      }
    } else {
      setPasswordErrorCode('INVALID_CREDENTIALS');
      setPasswordError(res.error?.message || 'Invalid email or password.');
    }
  };

  // --------------------------------------------------------------------------
  // SHARED SECOND FACTOR: TOTP Verification
  // --------------------------------------------------------------------------
  const handleMfaVerify = async (e?: FormEvent) => {
    e?.preventDefault();
    if (useRecoveryCode) {
      const trimmed = recoveryCode.trim().toUpperCase();
      if (!trimmed) {
        setMfaError('Please enter your single-use recovery code.');
        return;
      }
      setIsSubmitting(true);
      setMfaError('');
      const res = await mfaApi.verifyLogin({
        mfa_ticket: mfaTicket,
        recovery_code: trimmed,
      });
      setIsSubmitting(false);

      if (res.ok && res.data?.user) {
        const serverRole = normalizeRole(res.data.user.role);
        signIn(serverRole);
        navigate(ROLE_HOME[serverRole] || '/faculty');
        return;
      }
      setMfaError(res.error?.message || 'Invalid recovery code.');
      return;
    }

    const code = mfaDigits.join('');
    if (code.length < 6) {
      setMfaError('Enter all 6 digits of the authenticator code.');
      return;
    }

    setIsSubmitting(true);
    setMfaError('');
    const res = await mfaApi.verifyLogin({
      mfa_ticket: mfaTicket,
      code,
    });
    setIsSubmitting(false);

    if (res.ok && res.data?.user) {
      const serverRole = normalizeRole(res.data.user.role);
      signIn(serverRole);
      navigate(ROLE_HOME[serverRole] || '/faculty');
      return;
    }

    if (res.error?.code === 'NETWORK_ERROR' && !isProduction) {
      // Prototype demo fallback
      const normEmail = email.trim().toLowerCase();
      const fallbackRole: Role =
        normEmail.includes('principal')
          ? 'principal'
          : normEmail.includes('office')
          ? 'office'
          : normEmail.startsWith('hod') || normEmail.includes('deshmukh')
          ? 'hod'
          : normEmail.startsWith('admin')
          ? 'admin'
          : 'faculty';
      signIn(fallbackRole);
      navigate(ROLE_HOME[fallbackRole] || '/faculty');
      return;
    }

    setMfaDigits(Array(6).fill(''));
    mfaBoxes.current[0]?.focus();
    setMfaError(res.error?.message || 'Incorrect authenticator code.');
  };

  // Dev helper: autofill live TOTP code
  const handleAutofillDevTotp = async () => {
    setFetchingDevCode(true);
    setMfaError('');
    const res = await mfaApi.getDevCode(email);
    setFetchingDevCode(false);
    if (res.ok && res.data?.code) {
      const codeDigits = res.data.code.split('').slice(0, 6);
      setMfaDigits(codeDigits);
      mfaBoxes.current[5]?.focus();
    } else {
      setMfaError(res.error?.message || 'Could not retrieve development TOTP code.');
    }
  };

  // --------------------------------------------------------------------------
  // Keyboard & Clipboard Handlers for Digits
  // --------------------------------------------------------------------------
  const onMfaPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!text) return;
    setMfaDigits(Array.from({ length: 6 }, (_, i) => text[i] ?? ''));
    mfaBoxes.current[Math.min(text.length, 5)]?.focus();
  };

  const setMfaDigit = (i: number, v: string) => {
    const cleaned = v.replace(/\D/g, '');
    if (!cleaned) {
      setMfaDigits((prev) => prev.map((x, j) => (j === i ? '' : x)));
      return;
    }
    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6 - i).split('');
      setMfaDigits((prev) => {
        const next = [...prev];
        chars.forEach((c, offset) => {
          if (i + offset < 6) next[i + offset] = c;
        });
        return next;
      });
      setMfaError('');
      mfaBoxes.current[Math.min(i + chars.length, 5)]?.focus();
      return;
    }
    const d = cleaned;
    setMfaDigits((prev) => prev.map((x, j) => (j === i ? d : x)));
    setMfaError('');
    if (d && i < 5) mfaBoxes.current[i + 1]?.focus();
  };

  const onMfaKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (mfaDigits[i]) {
        setMfaDigits((prev) => prev.map((x, j) => (j === i ? '' : x)));
      } else if (i > 0) {
        setMfaDigits((prev) => prev.map((x, j) => (j === i - 1 ? '' : x)));
        mfaBoxes.current[i - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && i > 0) {
      mfaBoxes.current[i - 1]?.focus();
    } else if (e.key === 'ArrowRight' && i < 5) {
      mfaBoxes.current[i + 1]?.focus();
    }
  };

  const setDigit = (i: number, v: string) => {
    const cleaned = v.replace(/\D/g, '');
    if (!cleaned) {
      setDigits((prev) => prev.map((x, j) => (j === i ? '' : x)));
      return;
    }
    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6 - i).split('');
      setDigits((prev) => {
        const next = [...prev];
        chars.forEach((c, offset) => {
          if (i + offset < 6) next[i + offset] = c;
        });
        return next;
      });
      setOtpError('');
      boxes.current[Math.min(i + chars.length, 5)]?.focus();
      return;
    }
    const d = cleaned;
    setDigits((prev) => prev.map((x, j) => (j === i ? d : x)));
    setOtpError('');
    if (d && i < 5) boxes.current[i + 1]?.focus();
  };

  const onKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (digits[i]) {
        setDigits((prev) => prev.map((x, j) => (j === i ? '' : x)));
      } else if (i > 0) {
        setDigits((prev) => prev.map((x, j) => (j === i - 1 ? '' : x)));
        boxes.current[i - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && i > 0) {
      boxes.current[i - 1]?.focus();
    } else if (e.key === 'ArrowRight' && i < 5) {
      boxes.current[i + 1]?.focus();
    }
  };

  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    const code = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!code) return;
    setDigits(Array.from({ length: 6 }, (_, i) => code[i] ?? ''));
    boxes.current[Math.min(code.length, 5)]?.focus();
  };

  const locked = attempts <= 0;

  return (
    <div className="w-full min-h-screen bg-slate-50 flex flex-col justify-center items-center px-4 py-8 sm:py-12 text-slate-900 font-sans selection:bg-navy/10">
      <div className="w-full max-w-[530px] flex flex-col items-center">
        {/* Unified Institutional Access Card */}
        <div className="w-full bg-white rounded-2xl shadow-[0_4px_24px_rgba(0,0,0,0.06)] border border-slate-200/90 p-8 sm:p-10">
          {/* Institutional Identification Header */}
          <div className="flex items-center gap-4 pb-6 mb-7 border-b border-slate-100">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-navy text-white shadow-xs">
              <Logo size={42} light src={logoUrl} shortName={shortName} />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-[15px] sm:text-[16px] font-bold tracking-tight text-slate-900 leading-snug">
                {institutionName}
              </h1>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                <span className="text-[12px] font-medium text-slate-500">
                  {department}
                </span>
                <span className="text-slate-300 hidden sm:inline">•</span>
                <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200/60 tabular-nums">
                  {termLabel}
                </span>
              </div>
            </div>
          </div>

          {/* Form Content Area */}
          <div>
            {step === 'initial' && (
              <div>
                <div className="mb-5">
                  <h2 className="text-lg font-bold text-slate-900 tracking-tight">Staff Sign In</h2>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1 leading-relaxed">
                    Select your preferred authentication path to access your institutional account.
                  </p>
                </div>

                {/* Authentication Method Segmented Selector */}
                <div className="grid grid-cols-2 p-1 bg-slate-100/90 rounded-xl mb-6 border border-slate-200/60">
                  <button
                    type="button"
                    onClick={() => switchAuthMethod('email-otp')}
                    className={cn(
                      'flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold rounded-lg transition-all',
                      authMethod === 'email-otp'
                        ? 'bg-white text-navy shadow-xs border border-slate-200/80 font-bold'
                        : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    <Mail className="h-3.5 w-3.5 text-navy" />
                    <span>Email OTP</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchAuthMethod('authenticator')}
                    className={cn(
                      'flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold rounded-lg transition-all',
                      authMethod === 'authenticator'
                        ? 'bg-white text-navy shadow-xs border border-slate-200/80 font-bold'
                        : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    <Smartphone className="h-3.5 w-3.5 text-navy" />
                    <span>Authenticator</span>
                  </button>
                </div>

                {/* ---------------- PATH 1: SIGN IN WITH EMAIL OTP ---------------- */}
                {authMethod === 'email-otp' && (
                  <form onSubmit={handleEmailOtpRequest} noValidate>
                    <Field label="College email address" required error={emailError}>
                      {(id) => (
                        <Input
                          id={id}
                          type="email"
                          autoComplete="email"
                          inputMode="email"
                          value={email}
                          invalid={!!emailError}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            setEmailError('');
                          }}
                          placeholder={`e.g. s.patil@${COLLEGE.emailDomain}`}
                          className="font-mono text-sm h-11 border-slate-300 focus:border-navy"
                        />
                      )}
                    </Field>

                    {/* Primary Action: Send email code */}
                    <Button
                      type="submit"
                      variant="navy"
                      size="lg"
                      block
                      className="mt-5 font-semibold text-sm h-11 shadow-xs"
                      disabled={isSubmitting}
                    >
                      {isSubmitting ? (
                        <span className="flex items-center justify-center gap-2">
                          <RefreshCw className="h-4 w-4 animate-spin" />
                          Sending email code…
                        </span>
                      ) : (
                        <span className="flex items-center justify-center gap-2">
                          <Mail className="h-4 w-4" />
                          Send email code
                        </span>
                      )}
                    </Button>
                    <p className="mt-1.5 text-center text-[11px] text-slate-500">
                      We will send a 6-digit access code to your institutional inbox.
                    </p>

                    {/* Clean OR Divider */}
                    <div className="relative my-5 flex items-center justify-center">
                      <div className="w-full border-t border-slate-200" />
                      <span className="absolute bg-white px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                        OR
                      </span>
                    </div>

                    {/* Secondary Option: Switch to Authenticator Sign-in */}
                    <Button
                      type="button"
                      variant="secondary"
                      size="lg"
                      block
                      onClick={() => switchAuthMethod('authenticator')}
                      disabled={isSubmitting}
                      className="font-semibold text-sm h-11 border-slate-300 text-slate-700 hover:bg-slate-50 hover:border-slate-400 shadow-2xs"
                    >
                      <span className="flex items-center justify-center gap-2">
                        <KeyRound className="h-4 w-4 text-navy" />
                        Sign in with Authenticator
                      </span>
                    </Button>
                    <p className="mt-1.5 text-center text-[11px] text-slate-500">
                      Sign in using your password and enrolled authenticator app.
                    </p>
                  </form>
                )}

                {/* ---------------- PATH 2: SIGN IN WITH AUTHENTICATOR ---------------- */}
                {authMethod === 'authenticator' && (
                  <form onSubmit={handleAuthenticatorStart} noValidate>
                    <Field label="College email address" required error={emailError}>
                      {(id) => (
                        <Input
                          id={id}
                          type="email"
                          autoComplete="email"
                          inputMode="email"
                          value={email}
                          invalid={!!emailError}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            setEmailError('');
                          }}
                          placeholder={`e.g. s.patil@${COLLEGE.emailDomain}`}
                          className="font-mono text-sm h-11 border-slate-300 focus:border-navy"
                        />
                      )}
                    </Field>

                    <div className="mt-4">
                      <Field label="Institutional password" required error={passwordError}>
                        {(id) => (
                          <div className="relative">
                            <Input
                              id={id}
                              type={showPassword ? 'text' : 'password'}
                              autoComplete="current-password"
                              value={password}
                              invalid={!!passwordError}
                              onChange={(e) => {
                                setPassword(e.target.value);
                                setPasswordError('');
                                setPasswordErrorCode('');
                              }}
                              placeholder="Enter your institutional password"
                              className="text-sm h-11 pr-10 border-slate-300 focus:border-navy"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword(!showPassword)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-600 hover:text-slate-600 p-1"
                              aria-label={showPassword ? 'Hide password' : 'Show password'}
                            >
                              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                          </div>
                        )}
                      </Field>
                    </div>

                    {/* Unenrolled MFA Action Guidance */}
                    {passwordErrorCode === 'MFA_NOT_ENROLLED' && (
                      <div className="mt-3 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start justify-between gap-3">
                        <div className="flex-1">
                          <p className="font-semibold text-amber-900">MFA is not enabled for this account.</p>
                          <p className="mt-0.5 text-amber-800/90 leading-relaxed">
                            Sign in using the Email OTP path first, then set up an Authenticator in profile settings.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => switchAuthMethod('email-otp')}
                          className="shrink-0 px-2.5 py-1 text-xs font-bold text-amber-900 bg-amber-200/70 hover:bg-amber-200 rounded border border-amber-300 transition-colors"
                        >
                          Switch to Email OTP
                        </button>
                      </div>
                    )}

                    {/* Primary Action for Path 2: Continue to Authenticator */}
                    <Button
                      type="submit"
                      variant="navy"
                      size="lg"
                      block
                      className="mt-5 font-semibold text-sm h-11 shadow-xs"
                      disabled={isSubmitting}
                    >
                      {isSubmitting ? (
                        <span className="flex items-center justify-center gap-2">
                          <RefreshCw className="h-4 w-4 animate-spin" />
                          Verifying credentials…
                        </span>
                      ) : (
                        <span className="flex items-center justify-center gap-2">
                          <ShieldCheck className="h-4 w-4" />
                          Continue to Authenticator
                        </span>
                      )}
                    </Button>
                    <p className="mt-1.5 text-center text-[11px] text-slate-500">
                      Next step: Enter 6-digit TOTP code from your authenticator app (No email OTP sent).
                    </p>

                    {/* Clean OR Divider */}
                    <div className="relative my-5 flex items-center justify-center">
                      <div className="w-full border-t border-slate-200" />
                      <span className="absolute bg-white px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                        OR
                      </span>
                    </div>

                    {/* Secondary Option: Switch to Email OTP Sign-in */}
                    <Button
                      type="button"
                      variant="secondary"
                      size="lg"
                      block
                      onClick={() => switchAuthMethod('email-otp')}
                      disabled={isSubmitting}
                      className="font-semibold text-sm h-11 border-slate-300 text-slate-700 hover:bg-slate-50 hover:border-slate-400 shadow-2xs"
                    >
                      <span className="flex items-center justify-center gap-2">
                        <Mail className="h-4 w-4 text-navy" />
                        Sign in with Email OTP instead
                      </span>
                    </Button>
                    <p className="mt-1.5 text-center text-[11px] text-slate-500">
                      Passwordless verification code delivered to your college email.
                    </p>
                  </form>
                )}

                {/* Notice for Students */}
                <div className="mt-6 rounded-lg bg-slate-50 p-3 border border-slate-100 text-xs text-slate-500 leading-relaxed text-center">
                  <span className="font-semibold text-slate-700">Notice for Students:</span> Student login is not required. Automated attendance notices are delivered directly via email.
                </div>

                {/* Development-Only Account Helper */}
                {!isProduction && (
                  <div className="mt-4 pt-3 border-t border-slate-100">
                    <details className="group" open={!isProduction}>
                      <summary className="flex items-center justify-between cursor-pointer text-[11px] font-medium text-slate-600 hover:text-slate-600 select-none py-0.5">
                        <span className="flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          <span>Synthetic Test Accounts <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-1 py-0.5 rounded border border-emerald-200">DEMO</span></span>
                        </span>
                        <span className="text-[10px] text-slate-600 group-open:rotate-180 transition-transform">▼</span>
                      </summary>
                      <div className="mt-2 space-y-2">
                        <select
                          id="demo-role-selector"
                          value={email}
                          onChange={(e) => {
                            const newEmail = e.target.value;
                            setEmail(newEmail);
                            setEmailError('');
                            if (DEMO_ACCOUNTS[newEmail]) {
                              setPassword(DEMO_ACCOUNTS[newEmail].defaultPass);
                              setPasswordError('');
                              setPasswordErrorCode('');
                            }
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-navy focus:outline-none"
                        >
                          <optgroup label="Synthetic Demo Accounts (@example.test)">
                            {Object.entries(DEMO_ACCOUNTS).map(([accEmail, acc]) => (
                              <option key={accEmail} value={accEmail}>
                                {acc.label}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                        <p className="text-[10px] text-slate-600 leading-tight">
                          Demo Password: <span className="font-mono font-semibold text-slate-600">Demo@AMS2026!</span> &bull; TOTP Secret: <span className="font-mono font-semibold text-slate-600">JBSWY3DPEHPK3PXP</span>
                        </p>
                      </div>
                    </details>
                  </div>
                )}
              </div>
            )}

            {/* ---------------- STEP: ENTER EMAIL OTP ---------------- */}
            {step === 'email-otp' && (
              <form onSubmit={handleEmailOtpVerify} noValidate>
                <div className="flex items-center justify-between mb-4">
                  <button
                    type="button"
                    onClick={() => setStep('initial')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-navy transition-colors"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Back to sign-in methods
                  </button>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                    <Mail className="h-3 w-3" /> Email OTP
                  </span>
                </div>

                <div className="mb-5">
                  <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                    Enter Verification Code
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1 leading-relaxed">
                    A 6-digit access code was sent to <strong className="font-semibold text-slate-800">{email}</strong>
                  </p>
                </div>

                <div className="flex justify-between gap-1.5 sm:gap-2 my-5">
                  {digits.map((d, i) => (
                    <input
                      key={i}
                      ref={(el) => (boxes.current[i] = el)}
                      value={d}
                      disabled={locked || isSubmitting}
                      onChange={(e) => setDigit(i, e.target.value)}
                      onKeyDown={(e) => onKey(i, e)}
                      onPaste={onPaste}
                      onFocus={(e) => e.target.select()}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      autoComplete={i === 0 ? 'one-time-code' : 'off'}
                      aria-label={`Digit ${i + 1}`}
                      className={cn(
                        'h-12 w-11 sm:h-13 sm:w-12 rounded-lg border text-center text-lg sm:text-xl font-bold font-mono text-slate-900 shadow-2xs focus:outline-none transition-all',
                        otpError
                          ? 'border-red-400 focus:ring-2 focus:ring-red-200 text-red-600 bg-red-50/30'
                          : 'border-slate-300 focus:border-navy focus:ring-2 focus:ring-navy/20 bg-white',
                      )}
                    />
                  ))}
                </div>

                {otpError && (
                  <div className="mb-4">
                    <Banner tone="red" icon={<AlertCircle className="h-4 w-4" />}>
                      {otpError}
                    </Banner>
                  </div>
                )}

                <Button
                  type="submit"
                  variant="navy"
                  size="lg"
                  block
                  className="font-semibold text-sm h-11 shadow-xs"
                  disabled={locked || isSubmitting}
                >
                  {isSubmitting ? 'Verifying code…' : 'Verify and sign in'}
                </Button>

                <div className="mt-4 flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => setStep('initial')}
                    className="text-slate-500 hover:text-slate-800 font-medium"
                  >
                    Change email
                  </button>
                  <button
                    type="button"
                    disabled={resendIn > 0 || locked}
                    onClick={() => {
                      setResendIn(42);
                      setDigits(Array(6).fill(''));
                      boxes.current[0]?.focus();
                    }}
                    className={cn(
                      'font-medium transition-colors',
                      resendIn > 0 ? 'text-slate-600 cursor-not-allowed' : 'text-navy hover:underline'
                    )}
                  >
                    {resendIn > 0 ? `Resend code in 0:${String(resendIn).padStart(2, '0')}` : 'Resend code'}
                  </button>
                </div>

                <p className="mt-5 text-center text-2xs text-slate-600">
                  Codes expire after 5 minutes.
                </p>
              </form>
            )}

            {/* ---------------- STEP: ENTER AUTHENTICATOR TOTP / RECOVERY ---------------- */}
            {step === 'mfa-totp' && (
              <form onSubmit={handleMfaVerify} noValidate>
                <div className="flex items-center justify-between mb-4">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('initial');
                      setMfaError('');
                      setUseRecoveryCode(false);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-navy transition-colors"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Back to sign-in methods
                  </button>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                    <Smartphone className="h-3 w-3" /> Authenticator
                  </span>
                </div>

                <div className="mb-5">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-emerald-600" />
                    <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                      Enter Authenticator Code
                    </h2>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1 leading-relaxed">
                    {useRecoveryCode
                      ? 'Enter one of your single-use recovery codes to complete sign-in.'
                      : 'Enter the 6-digit verification code from your authenticator app (Google Authenticator, Microsoft Authenticator, 1Password).'}
                  </p>
                  <div className="mt-2 text-2xs text-slate-600 bg-slate-50 rounded-md px-2.5 py-1.5 border border-slate-200/80">
                    Signing in as: <span className="font-mono font-semibold text-slate-800">{email}</span>
                  </div>
                </div>

                {!useRecoveryCode ? (
                  <div>
                    <div className="flex justify-between gap-1.5 sm:gap-2 my-5">
                      {mfaDigits.map((d, i) => (
                        <input
                          key={i}
                          ref={(el) => (mfaBoxes.current[i] = el)}
                          value={d}
                          disabled={isSubmitting}
                          onChange={(e) => setMfaDigit(i, e.target.value)}
                          onKeyDown={(e) => onMfaKey(i, e)}
                          onPaste={onMfaPaste}
                          onFocus={(e) => e.target.select()}
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={6}
                          autoComplete={i === 0 ? 'one-time-code' : 'off'}
                          aria-label={`Authenticator Digit ${i + 1}`}
                          className={cn(
                            'h-12 w-11 sm:h-13 sm:w-12 rounded-lg border text-center text-lg sm:text-xl font-bold font-mono text-slate-900 shadow-2xs focus:outline-none transition-all',
                            mfaError
                              ? 'border-red-400 focus:ring-2 focus:ring-red-200 text-red-600 bg-red-50/30'
                              : 'border-slate-300 focus:border-navy focus:ring-2 focus:ring-navy/20 bg-white',
                          )}
                        />
                      ))}
                    </div>

                    {/* Development Quick Autofill Helper */}
                    {!isProduction && (
                      <div className="mb-4 p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 text-emerald-800">
                          <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                          <span className="font-medium">Local Dev Helper:</span>
                        </div>
                        <button
                          type="button"
                          onClick={handleAutofillDevTotp}
                          disabled={fetchingDevCode}
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded text-xs shadow-2xs transition-colors flex items-center gap-1.5"
                        >
                          {fetchingDevCode ? (
                            <RefreshCw className="h-3 w-3 animate-spin" />
                          ) : (
                            <KeyRound className="h-3 w-3" />
                          )}
                          <span>Autofill Live TOTP</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="my-5">
                    <Field label="Single-use Recovery Code" required error={mfaError}>
                      {(id) => (
                        <Input
                          id={id}
                          type="text"
                          value={recoveryCode}
                          onChange={(e) => {
                            setRecoveryCode(e.target.value.toUpperCase());
                            setMfaError('');
                          }}
                          placeholder="e.g. DEMO-RECV-0001"
                          className="font-mono text-center tracking-widest text-base font-bold uppercase h-12 border-slate-300 focus:border-navy"
                          autoFocus
                        />
                      )}
                    </Field>
                    {!isProduction && (
                      <div className="mt-2 text-[11px] text-slate-500 bg-slate-50 p-2 rounded border border-slate-200 flex items-center justify-between">
                        <span>Demo Code: <strong className="font-mono text-slate-700">DEMO-RECV-0002</strong></span>
                        <button
                          type="button"
                          onClick={() => {
                            setRecoveryCode('DEMO-RECV-0002');
                            setMfaError('');
                          }}
                          className="text-navy hover:underline font-semibold"
                        >
                          Fill Code
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {mfaError && !useRecoveryCode && (
                  <div className="mb-4">
                    <Banner tone="red" icon={<AlertCircle className="h-4 w-4" />}>
                      {mfaError}
                    </Banner>
                  </div>
                )}

                <Button
                  type="submit"
                  variant="navy"
                  size="lg"
                  block
                  className="font-semibold text-sm h-11 shadow-xs"
                  disabled={
                    isSubmitting ||
                    (!useRecoveryCode && !mfaDigits.every((d) => /^\d$/.test(d))) ||
                    (useRecoveryCode && recoveryCode.trim().length < 6)
                  }
                >
                  {isSubmitting ? 'Verifying authenticator…' : 'Verify and sign in'}
                </Button>

                <div className="mt-4 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setUseRecoveryCode(!useRecoveryCode);
                      setMfaError('');
                    }}
                    className="text-xs font-semibold text-navy hover:underline inline-flex items-center gap-1.5"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {useRecoveryCode
                      ? 'Use 6-digit authenticator code instead'
                      : 'Lost device access? Use a recovery code'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        {/* Minimalist Single-Line Institutional Footer */}
        <footer className="mt-6 text-center text-xs text-slate-600 leading-normal max-w-2xl px-4">
          <p className="hidden sm:block whitespace-nowrap">
            {footerText}
          </p>
          <div className="sm:hidden space-y-0.5">
            <p>{footerText}</p>
          </div>
        </footer>
      </div>
    </div>
  );
}
