import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Check, CheckCircle2, RefreshCw, Shield, ShieldCheck } from 'lucide-react';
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
  const [authenticatedRole, setAuthenticatedRole] = useState<Role | null>(null);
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
        setAuthenticatedRole(serverRole);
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
  const defaultRole: Role = authenticatedRole ?? person?.role ?? 'faculty';
  const others = (['faculty', 'hod', 'admin'] as Role[]).filter((r) => r !== defaultRole);
  const label = (r: Role) => (r === 'faculty' ? 'Faculty' : r === 'hod' ? 'HOD' : 'Admin');

  return (
    <div className="w-full min-h-screen bg-surface flex flex-col justify-between items-center py-6 px-4 md:px-8 font-body-md text-on-surface">
      {/* Top System Authority Bar (Stitch Academic Sovereign) */}
      <header className="w-full max-w-5xl flex flex-wrap items-center justify-between gap-3 bg-surface-container-low px-5 py-3 rounded-xl shadow-sm border border-outline-variant">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-surface-container-highest text-on-surface-variant font-label-sm text-label-sm uppercase tracking-wider font-semibold">
            <span className="w-2 h-2 rounded-full bg-secondary animate-pulse" />
            Institutional Portal
          </span>
          <span className="hidden sm:inline-block text-outline-variant">•</span>
          <span className="text-on-surface-variant font-label-md text-label-md hidden sm:inline-block">{COLLEGE.name}</span>
          <span className="text-outline-variant hidden sm:inline-block">•</span>
          <span className="text-on-surface-variant font-label-md text-label-md hidden sm:inline-block font-semibold">{COLLEGE.department}</span>
        </div>
        <div className="flex items-center gap-4 text-on-surface-variant font-label-sm text-label-sm">
          <div className="flex items-center gap-1.5 bg-surface-container-lowest px-2.5 py-1 rounded shadow-xs border border-outline-variant">
            <span className="font-tabular-data-md text-tabular-data-md text-on-surface font-semibold">{COLLEGE.term}</span>
          </div>
          <div className="flex items-center gap-1 text-on-surface-variant">
            <Shield className="h-3.5 w-3.5 text-secondary" />
            <span>Encrypted Session</span>
          </div>
        </div>
      </header>

      {/* Main Container: Centered Authentication Frame */}
      <main className="w-full max-w-5xl my-auto py-8">
        <div className="bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 border border-outline-variant">
          {/* Left Banner: Institutional Credentials & Status Metric Rail */}
          <div className="lg:col-span-5 bg-primary-container text-on-primary p-8 flex flex-col justify-between relative overflow-hidden">
            <div className="absolute -right-16 -bottom-16 w-64 h-64 rounded-full bg-secondary opacity-10 blur-3xl pointer-events-none" />
            <div className="absolute top-0 right-0 w-32 h-32 bg-secondary-container opacity-5 rounded-bl-full pointer-events-none" />

            <div className="relative z-10">
              {/* Institutional Emblem */}
              <div className="flex items-center gap-4 mb-6">
                <Logo size={52} light />
                <div className="min-w-0">
                  <p className="font-label-sm text-label-sm text-secondary-container uppercase tracking-wider font-semibold">State Autonomous Institute</p>
                  <h1 className="font-headline-sm text-headline-sm text-on-primary leading-tight font-bold">GCOEK</h1>
                </div>
              </div>

              {/* College Name & Authority */}
              <div className="space-y-1 mb-8">
                <h2 className="font-headline-md text-headline-md font-bold text-on-primary leading-snug tracking-tight">
                  {COLLEGE.name}
                </h2>
                <p className="font-body-sm text-body-sm text-on-primary-container">
                  Autonomous Institute of Government of Maharashtra • Estd. 1960
                </p>
                <div className="inline-block mt-3 px-2 py-0.5 rounded bg-surface-tint/30 text-secondary-container font-label-sm text-label-sm font-semibold border border-secondary-container/20">
                  Attendance Management System v3.4.2-PROD
                </div>
              </div>

              {/* Operational Metrics Pill List */}
              <div className="space-y-3 pt-4">
                <div className="p-3 rounded-lg bg-surface-container-highest/10 flex items-start gap-3 border border-white/10">
                  <ShieldCheck className="h-5 w-5 text-secondary-container mt-0.5 shrink-0" />
                  <div className="text-left">
                    <div className="font-label-md text-label-md text-on-primary font-semibold">Roster Sync Status</div>
                    <div className="font-body-sm text-body-sm text-on-primary-container">Continuous sync across classroom &amp; laboratory rosters</div>
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-surface-container-highest/10 flex items-start gap-3 border border-white/10">
                  <CheckCircle2 className="h-5 w-5 text-secondary-container mt-0.5 shrink-0" />
                  <div className="text-left">
                    <div className="font-label-md text-label-md text-on-primary font-semibold">Attendance Threshold</div>
                    <div className="font-body-sm text-body-sm text-on-primary-container">Mandatory 75% Statutory Attendance Threshold (RULE-ATT-001)</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Notice within Dark Sidebar */}
            <div className="relative z-10 pt-6 mt-8 border-t border-white/10">
              <div className="flex items-center justify-between text-on-primary-container font-body-sm text-body-sm">
                <span>Academic Year 2024–25</span>
                <span className="font-tabular-data-md text-tabular-data-md font-semibold text-secondary-fixed">Semesters: Even</span>
              </div>
            </div>
          </div>

          {/* Right Workbench: 2-Step OTP Authentication Flow */}
          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between bg-surface-container-lowest">
            <div>
              {/* Header Security Advisory */}
              <div className="flex items-center justify-between mb-4">
                <span className="px-2.5 py-1 rounded-md bg-surface-container text-on-surface font-label-sm text-label-sm font-semibold uppercase tracking-wide border border-outline-variant">
                  Staff Multi-Factor Verification
                </span>
                <span className="font-label-sm text-label-sm text-secondary flex items-center gap-1 font-semibold">
                  <ShieldCheck className="h-4 w-4" /> High Assurance
                </span>
              </div>

              {step === 'email' && (
                <form onSubmit={sendCode} noValidate>
                  <div className="mb-6">
                    <h2 className="font-headline-md text-headline-md font-bold text-on-surface tracking-tight">
                      Institutional Sign In
                    </h2>
                    <p className="font-body-md text-body-md text-on-surface-variant mt-1">
                      Enter your authorized institutional college email to receive a secure 6-digit access OTP.
                    </p>
                  </div>

                  {/* LOCAL DEMO — ROLE TESTING (Visible only when local demo flag is active) */}
                  {!isProduction && (
                    <div className="mb-4 rounded-xl border border-secondary-container/40 bg-secondary-fixed/10 p-3 sm:p-3.5">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="inline-flex items-center gap-1.5 text-2xs font-bold uppercase tracking-wider text-secondary">
                          <span className="h-2 w-2 rounded-full bg-secondary animate-pulse" />
                          LOCAL DEMO — ROLE TESTING
                        </span>
                        <span className="text-2xs font-mono font-semibold text-secondary bg-surface-container px-1.5 py-0.5 rounded border border-outline-variant">
                          Demo Helper
                        </span>
                      </div>
                      <label htmlFor="demo-role-selector" className="block text-2xs font-semibold text-on-surface mb-1">
                        Select testing identity / role:
                      </label>
                      <select
                        id="demo-role-selector"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          setEmailError('');
                        }}
                        className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 text-xs font-medium text-on-surface shadow-xs focus:border-secondary focus:outline-none focus:ring-1 focus:ring-secondary"
                      >
                        <optgroup label="Live Mailbox OTP Test (Real Email Delivery)">
                          <option value="computingscloud@gmail.com">Faculty · computingscloud@gmail.com (Live Mailbox)</option>
                        </optgroup>
                        <optgroup label="Faculty Role (Teaching Staff)">
                          <option value="s.patil@gcoek.ac.in">Faculty · Prof. S. Patil (s.patil@gcoek.ac.in)</option>
                          <option value="faculty.kulkarni@college.edu">Faculty · Prof. S. R. Kulkarni (faculty.kulkarni@college.edu)</option>
                        </optgroup>
                        <optgroup label="HOD Role (Department Head)">
                          <option value="hod.cse@gcoek.ac.in">HOD · Dr. A. Kulkarni (hod.cse@gcoek.ac.in)</option>
                          <option value="v.deshmukh@gcoek.ac.in">HOD · Dr. V. M. Deshmukh (v.deshmukh@gcoek.ac.in)</option>
                        </optgroup>
                        <optgroup label="Admin Role (System Administrator)">
                          <option value="admin@gcoek.ac.in">Admin · System Administrator (admin@gcoek.ac.in)</option>
                          <option value="r.deshpande@gcoek.ac.in">Admin · Mr. R. Deshpande (r.deshpande@gcoek.ac.in)</option>
                        </optgroup>
                      </select>
                      <p className="mt-1.5 text-2xs text-on-surface-variant leading-tight">
                        Populates the authorized email. The backend strictly determines and authorizes the role upon OTP verification.
                      </p>
                    </div>
                  )}

                  <Field label="College email address" required error={emailError}>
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
                        className="font-mono text-sm bg-surface-container-low border-outline-variant"
                      />
                    )}
                  </Field>

                  <Button
                    type="submit"
                    variant="navy"
                    size="lg"
                    block
                    className="mt-6 font-bold shadow-md bg-primary hover:bg-primary-container text-on-primary"
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <span className="flex items-center gap-2">
                        <RefreshCw className="h-4 w-4 animate-spin" />
                        Generating access OTP…
                      </span>
                    ) : (
                      'Send code'
                    )}
                  </Button>

                  <div className="mt-6 rounded-lg bg-surface-container-low p-3.5 border border-outline-variant text-xs text-on-surface-variant leading-relaxed">
                    <strong className="font-semibold text-on-surface">Student Notice:</strong> Students do not possess login accounts. Automated 75% attendance deficiency warning alerts are delivered directly to registered student email addresses.
                  </div>
                </form>
              )}

              {step === 'otp' && (
                <form onSubmit={verify} noValidate>
                  <button
                    type="button"
                    onClick={() => setStep('email')}
                    className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant hover:text-on-surface"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Back to email entry
                  </button>

                  <h2 className="font-headline-md text-headline-md font-bold text-on-surface tracking-tight">
                    Enter Verification Code
                  </h2>
                  <p className="mt-1 font-body-md text-body-md text-on-surface-variant">
                    We sent a 6-digit one-time code to <strong className="font-semibold text-on-surface font-mono">{email}</strong>.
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
                          'h-13 w-12 rounded-lg border bg-surface-container-low text-center text-xl font-bold text-on-surface shadow-xs focus:outline-none focus:ring-2 transition-all',
                          otpError
                            ? 'border-error focus:ring-error/30 text-error'
                            : 'border-outline-variant focus:border-secondary focus:ring-secondary/20',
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
                    variant="navy"
                    size="lg"
                    block
                    className="mt-6 font-bold shadow-md bg-primary hover:bg-primary-container text-on-primary"
                    disabled={locked || isSubmitting}
                  >
                    {isSubmitting ? 'Verifying token…' : 'Verify and sign in'}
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

                  <div className="mt-6 rounded-lg bg-surface-container-low p-3 border border-outline-variant text-xs text-on-surface-variant">
                    {backendMode === 'live' || isProduction
                      ? 'Code expires in 5 minutes. For security, consecutive failed attempts will temporarily lock sign-in.'
                      : 'Prototype preview mode: Any 6 numeric digits authenticate you. Entering 000000 simulates an invalid code.'}
                  </div>
                </form>
              )}

              {step === 'done' && (
                <div>
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-secondary-container text-on-secondary-container ring-8 ring-secondary-container/30">
                    <Check className="h-7 w-7 text-secondary" />
                  </div>
                  <h2 className="mt-5 text-center font-headline-md text-headline-md font-bold tracking-tight text-on-surface">
                    Authenticated
                  </h2>
                  <p className="mt-1 text-center font-body-md text-body-md text-on-surface-variant">
                    Welcome, <strong className="font-semibold text-on-surface">{displayName}</strong>.
                  </p>

                  <div className="mt-6 space-y-3">
                    <Button
                      variant="primary"
                      size="lg"
                      block
                      className="font-bold shadow-md bg-primary text-on-primary hover:bg-primary-container"
                      onClick={() => go(defaultRole)}
                    >
                      Continue to {label(defaultRole)} Dashboard
                    </Button>
                    <div className="text-center text-xs text-on-surface-variant font-medium py-1">or preview another role:</div>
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
          </div>
        </div>
      </main>

      {/* Footer Authority Bar */}
      <footer className="w-full max-w-5xl text-center text-xs text-on-surface-variant pt-4 pb-2">
        <p>{COLLEGE.name} • {COLLEGE.affiliation}</p>
        <p className="mt-0.5 text-[11px] text-outline">Statutory attendance tracking and reporting system · {COLLEGE.department}</p>
      </footer>
    </div>
  );
}
