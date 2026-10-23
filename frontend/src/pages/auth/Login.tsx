import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Check, CheckCircle2, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react';
import type { Role } from '../../types';
import { COLLEGE, PEOPLE } from '../../data/catalog';
import { ALLOW_DEMO_SEED, useApp } from '../../store/AppStore';
import { authApi } from '../../lib/api';
import { ROLE_HOME } from '../../components/Shell';
import { Banner, Button, Field, Input, Logo } from '../../components/ui';
import { cn } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

type Step = 'email' | 'otp' | 'done';

export default function Login() {
  useDocumentTitle('Staff Sign In');
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('s.patil@gcoek.ac.in');
  const [emailError, setEmailError] = useState('');
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''));
  const [attempts, setAttempts] = useState(3);
  const [otpError, setOtpError] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isProduction = import.meta.env.PROD || !ALLOW_DEMO_SEED;
  const [backendMode, setBackendMode] = useState<'live' | 'mock'>('live');
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const { signIn } = useApp();
  const navigate = useNavigate();

  const person = Object.values(PEOPLE).find((p) => p.email === email.trim().toLowerCase());
  const displayName = person?.name ?? email.split('@')[0];

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const sendCode = async (e: FormEvent) => {
    e.preventDefault();
    const v = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
      setEmailError('Please enter a valid institutional email address.');
      return;
    }
    setEmailError('');
    setIsSubmitting(true);

    const res = await authApi.requestOtp(v);
    setIsSubmitting(false);

    if (res.ok) {
      setBackendMode('live');
      setDigits(Array(6).fill(''));
      setOtpError('');
      setAttempts(3);
      setResendIn(res.data?.expires_in_seconds ? 60 : 42);
      setStep('otp');
      setTimeout(() => boxes.current[0]?.focus(), 0);
    } else if (res.error?.code === 'NETWORK_ERROR') {
      if (isProduction) {
        setEmailError('Cannot connect to authentication server. Please check your network connection.');
      } else {
        setBackendMode('mock');
        setDigits(Array(6).fill(''));
        setOtpError('');
        setAttempts(3);
        setResendIn(42);
        setStep('otp');
        setTimeout(() => boxes.current[0]?.focus(), 0);
      }
    } else {
      setEmailError(res.error?.message || 'Failed to send OTP code.');
    }
  };

  const verify = async (e?: FormEvent) => {
    e?.preventDefault();
    const code = digits.join('');
    if (code.length < 6) {
      setOtpError('Enter all 6 digits of the OTP.');
      return;
    }

    if (backendMode === 'live') {
      setIsSubmitting(true);
      const res = await authApi.verifyOtp(email, code);
      setIsSubmitting(false);

      if (res.ok && res.data?.user) {
        const serverRole = res.data.user.role.toLowerCase() as Role;
        signIn(serverRole);
        if (isProduction) {
          navigate(ROLE_HOME[serverRole] || '/faculty');
          return;
        }
        setStep('done');
        return;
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

    // Prototype fallback mode (when backend is offline)
    if (code === '000000') {
      const left = attempts - 1;
      setAttempts(left);
      setDigits(Array(6).fill(''));
      boxes.current[0]?.focus();
      setOtpError(left > 0 ? `Incorrect code. ${left} attempt${left > 1 ? 's' : ''} left.` : 'Too many wrong codes. Sign-in locked for 15 minutes.');
      return;
    }
    setStep('done');
  };

  const setDigit = (i: number, v: string) => {
    const d = v.replace(/\D/g, '').slice(-1);
    setDigits((prev) => prev.map((x, j) => (j === i ? d : x)));
    setOtpError('');
    if (d && i < 5) boxes.current[i + 1]?.focus();
  };

  const onKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[i] && i > 0) boxes.current[i - 1]?.focus();
    if (e.key === 'ArrowLeft' && i > 0) boxes.current[i - 1]?.focus();
    if (e.key === 'ArrowRight' && i < 5) boxes.current[i + 1]?.focus();
  };

  const onPaste = (e: ClipboardEvent) => {
    const code = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!code) return;
    e.preventDefault();
    setDigits(Array.from({ length: 6 }, (_, i) => code[i] ?? ''));
    boxes.current[Math.min(code.length, 5)]?.focus();
  };

  const go = (role: Role) => {
    signIn(role);
    navigate(ROLE_HOME[role]);
  };

  const locked = attempts <= 0;
  const defaultRole: Role = person?.role ?? 'faculty';
  const others = (['faculty', 'hod', 'admin'] as Role[]).filter((r) => r !== defaultRole);
  const label = (r: Role) => (r === 'faculty' ? 'Faculty' : r === 'hod' ? 'HOD' : 'Admin');

  return (
    <div className="flex min-h-screen flex-col bg-surface lg:flex-row">
      {/* Brand Hero Panel */}
      <section className="flex flex-col justify-between bg-navy-900 px-6 py-8 text-white lg:w-1/2 lg:px-16 lg:py-16 relative overflow-hidden border-b lg:border-b-0 lg:border-r border-navy-800">
        <div className="relative z-10 flex items-center gap-4">
          <Logo size={52} light />
          <div>
            <div className="text-base font-bold sm:text-lg leading-tight">{COLLEGE.name}</div>
            <div className="text-xs text-slate-300 font-medium">{COLLEGE.affiliation} · Established 1984</div>
          </div>
        </div>

        <div className="relative z-10 my-10 max-w-lg lg:my-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/20 px-3 py-1 text-xs font-semibold text-accent-soft border border-accent/40 mb-4">
            <ShieldCheck className="h-4 w-4 text-accent" />
            Official Institutional Portal
          </span>
          <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
            Attendance Management System
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-300">
            Secure, statutory attendance recording, roster synchronization, and Maharashtra University Act compliance reporting for departmental staff.
          </p>

          <div className="mt-8 space-y-3">
            <div className="flex items-center gap-3 text-sm text-slate-300">
              <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
              <span>Passwordless email OTP authentication with audit trail</span>
            </div>
            <div className="flex items-center gap-3 text-sm text-slate-300">
              <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
              <span>Offline roster marking with automatic IndexedDB synchronization</span>
            </div>
            <div className="flex items-center gap-3 text-sm text-slate-300">
              <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
              <span>Statutory 75.0% threshold calculation and automated student warnings</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-slate-400 flex items-center justify-between border-t border-navy-800 pt-4">
          <span>All logins are cryptographically logged for audit compliance.</span>
          <span className="hidden sm:inline">GCOE Kolhapur AMS v2.0</span>
        </div>
      </section>

      {/* Form Interaction Panel */}
      <section className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8 lg:px-12">
        <div className="w-full max-w-[440px] rounded-2xl border border-line bg-white p-7 sm:p-9 shadow-card">
          {step === 'email' && (
            <form onSubmit={sendCode} noValidate>
              <div className="flex items-center gap-2 mb-1">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-accent">
                  <KeyRound className="h-4 w-4" />
                </span>
                <span className="text-xs font-bold uppercase tracking-wider text-ink-500">Staff Sign In</span>
              </div>
              <h2 className="text-2xl font-bold tracking-tight text-ink-900">Institutional Access</h2>
              <p className="mt-1 text-sm text-ink-600">
                Enter your institutional college email to receive a 6-digit access code.
              </p>

              <Field label="College email address" required error={emailError} className="mt-6">
                {(id) => (
                  <Input
                    id={id}
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    value={email}
                    invalid={!!emailError}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={`e.g. s.patil@${COLLEGE.emailDomain}`}
                    className="font-mono text-sm"
                  />
                )}
              </Field>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                block
                className="mt-6 font-bold shadow-sm"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <span className="flex items-center gap-2">
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    Sending access code…
                  </span>
                ) : (
                  'Send code'
                )}
              </Button>

              <div className="mt-6 rounded-lg bg-surface-subtle p-3.5 border border-line text-xs text-ink-600 leading-relaxed">
                <strong className="font-semibold text-ink-800">Student Notice:</strong> Students do not possess login accounts. Automated 75% attendance deficiency warning alerts are delivered directly to registered student email addresses.
              </div>
            </form>
          )}

          {step === 'otp' && (
            <form onSubmit={verify} noValidate>
              <button
                type="button"
                onClick={() => setStep('email')}
                className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-ink-500 hover:text-ink-900"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back to email entry
              </button>

              <h2 className="text-2xl font-bold tracking-tight text-ink-900">Enter Verification Code</h2>
              <p className="mt-1 text-sm text-ink-600">
                We sent a 6-digit one-time code to <strong className="font-semibold text-ink-900 font-mono">{email}</strong>.
              </p>

              <div className="mt-6 flex justify-between gap-2" onPaste={onPaste}>
                {digits.map((d, i) => (
                  <input
                    key={i}
                    ref={(el) => (boxes.current[i] = el)}
                    value={d}
                    disabled={locked || isSubmitting}
                    onChange={(e) => setDigit(i, e.target.value)}
                    onKeyDown={(e) => onKey(i, e)}
                    inputMode="numeric"
                    autoComplete={i === 0 ? 'one-time-code' : 'off'}
                    aria-label={`Digit ${i + 1}`}
                    className={cn(
                      'h-13 w-12 rounded-lg border bg-white text-center text-xl font-bold text-ink-900 shadow-xs focus:outline-none focus:ring-2 transition-all',
                      otpError
                        ? 'border-bad-dot focus:ring-bad-dot/30 text-bad-text'
                        : 'border-line-strong focus:border-accent focus:ring-accent/20',
                    )}
                  />
                ))}
              </div>

              {otpError && (
                <div className="mt-4">
                  <Banner tone="red" icon={<AlertCircle className="h-4 w-4" />}>
                    {otpError}
                  </Banner>
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                block
                className="mt-6 font-bold shadow-sm"
                disabled={locked || isSubmitting}
              >
                {isSubmitting ? 'Verifying credentials…' : 'Verify and sign in'}
              </Button>

              <div className="mt-4 flex items-center justify-between text-xs">
                <Button variant="link" size="sm" onClick={() => setStep('email')}>
                  Use different email
                </Button>
                <Button
                  size="sm"
                  variant={resendIn > 0 ? 'ghost' : 'secondary'}
                  disabled={resendIn > 0 || locked}
                  onClick={() => {
                    setResendIn(42);
                    setDigits(Array(6).fill(''));
                    boxes.current[0]?.focus();
                  }}
                >
                  {resendIn > 0 ? `Resend in 0:${String(resendIn).padStart(2, '0')}` : 'Resend code'}
                </Button>
              </div>

              <div className="mt-6 rounded-lg bg-surface-subtle p-3 border border-line text-xs text-ink-500">
                {backendMode === 'live' || isProduction
                  ? 'Code expires in 10 minutes. For security, consecutive failed attempts will temporarily lock sign-in.'
                  : 'Prototype preview mode: Any 6 numeric digits authenticate you. Entering 000000 simulates an invalid code.'}
              </div>
            </form>
          )}

          {step === 'done' && (
            <div>
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-ok-fill text-ok-text ring-8 ring-ok-fill/40">
                <Check className="h-7 w-7" />
              </div>
              <h2 className="mt-5 text-center text-2xl font-bold tracking-tight text-ink-900">
                Authenticated
              </h2>
              <p className="mt-1 text-center text-sm text-ink-600">
                Welcome, <strong className="font-semibold text-ink-900">{displayName}</strong>.
              </p>

              <div className="mt-6 space-y-3">
                <Button
                  variant="primary"
                  size="lg"
                  block
                  className="font-bold shadow-sm"
                  onClick={() => go(defaultRole)}
                >
                  Continue to {label(defaultRole)} Dashboard
                </Button>
                <div className="text-center text-xs text-ink-500 font-medium py-1">or preview another role:</div>
                <div className="grid grid-cols-2 gap-2">
                  {others.map((r) => (
                    <Button key={r} size="md" variant="secondary" onClick={() => go(r)}>
                      As {label(r)}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
