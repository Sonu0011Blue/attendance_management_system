import { useEffect, useState, useRef, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  User,
  ShieldCheck,
  ShieldAlert,
  KeyRound,
  Mail,
  Smartphone,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Eye,
  EyeOff,
  Copy,
  Check,
  RefreshCw,
  Building2,
  Clock,
  History,
  FileKey,
  Trash2,
} from 'lucide-react';
import { Card, Button, Input, Field, Banner, Pill } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { useInstitution } from '../../context/InstitutionContext';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import {
  profileApi,
  mfaApi,
  type UserProfileData,
  type SecurityActivityLog,
  getCurrentUser,
  setStoredUser,
} from '../../lib/api';
import { cn, fmtLongDate } from '../../lib/format';

type Tab = 'overview' | 'password' | 'authenticator' | 'activity';

function SettingsCard({
  title,
  subtitle,
  children,
  className,
}: {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn('p-6 border-slate-200 shadow-xs space-y-5', className)}>
      {(title || subtitle) && (
        <div className="pb-3 border-b border-slate-100">
          {title && <h3 className="text-base font-bold text-slate-900">{title}</h3>}
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
      )}
      {children}
    </Card>
  );
}

export default function ProfileAndSecurity() {
  useDocumentTitle('Profile & Security');
  const rawToast = useToast();
  const toast = {
    success: (msg: React.ReactNode) => rawToast(msg, 'success'),
    danger: (msg: React.ReactNode) => rawToast(msg, 'warning'),
    warning: (msg: React.ReactNode) => rawToast(msg, 'warning'),
    info: (msg: React.ReactNode) => rawToast(msg, 'info'),
  };
  const { institutionName, shortName, statusBadge } = useInstitution();

  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<UserProfileData | null>(null);
  const [activity, setActivity] = useState<SecurityActivityLog[]>([]);

  // Profile Edit State
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editFullName, setEditFullName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Password Change Wizard State
  const [pwdStep, setPwdStep] = useState<'request' | 'verify' | 'new_password' | 'done'>('request');
  const [pwdOtp, setPwdOtp] = useState('');
  const [pwdTicket, setPwdTicket] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [sendingPwdOtp, setSendingPwdOtp] = useState(false);
  const [verifyingPwdOtp, setVerifyingPwdOtp] = useState(false);
  const [savingNewPwd, setSavingNewPwd] = useState(false);
  const [pwdOtpCooldown, setPwdOtpCooldown] = useState(0);

  // Authenticator (TOTP) State
  const [mfaStatus, setMfaStatus] = useState<{
    isEnabled: boolean;
    hasPending: boolean;
    remainingCodes: number;
  }>({ isEnabled: false, hasPending: false, remainingCodes: 0 });
  const [mfaAction, setMfaAction] = useState<'none' | 'enroll' | 'replace' | 'disable' | 'recovery'>('none');
  const [mfaSetupSecret, setMfaSetupSecret] = useState('');
  const [mfaQrUrl, setMfaQrUrl] = useState('');
  const [mfaDigits, setMfaDigits] = useState<string[]>(Array(6).fill(''));
  const [mfaRecoveryCodes, setMfaRecoveryCodes] = useState<string[]>([]);
  const [mfaLoading, setMfaLoading] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  // Replace / Disable inputs
  const [currentTotpCode, setCurrentTotpCode] = useState('');
  const [disableMethod, setDisableMethod] = useState<'code' | 'recovery_code' | 'email_otp'>('code');
  const [disableRecoveryCode, setDisableRecoveryCode] = useState('');

  // Emergency Recovery State
  const [recoveryOtp, setRecoveryOtp] = useState('');
  const [recoveryTicket, setRecoveryTicket] = useState('');
  const [sendingRecoveryOtp, setSendingRecoveryOtp] = useState(false);
  const [verifyingRecoveryOtp, setVerifyingRecoveryOtp] = useState(false);
  const [recoveryCooldown, setRecoveryCooldown] = useState(0);

  const mfaInputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // ---------------------------------------------------------------------------
  // Data Loaders
  // ---------------------------------------------------------------------------
  const loadProfile = async () => {
    setLoading(true);
    try {
      const res = await profileApi.getProfile();
      if (res.ok && res.data) {
        setProfile(res.data.profile);
        setEditFullName(res.data.profile.full_name);
        setEditPhone(res.data.profile.phone_number || '');
        setActivity(res.data.security_activity || []);
        setMfaStatus({
          isEnabled: res.data.profile.mfa_enabled,
          hasPending: false,
          remainingCodes: 0,
        });
      } else {
        toast.danger(res.error?.message || 'Could not load profile details.');
      }

      // Check MFA status
      const mfaRes = await mfaApi.getStatus();
      if (mfaRes.ok && mfaRes.data) {
        setMfaStatus({
          isEnabled: mfaRes.data.is_enabled,
          hasPending: mfaRes.data.has_pending,
          remainingCodes: mfaRes.data.recovery_codes_remaining,
        });
      }
    } catch {
      toast.danger('Network error loading profile.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, []);

  // Cooldown timers
  useEffect(() => {
    if (pwdOtpCooldown > 0) {
      const t = setTimeout(() => setPwdOtpCooldown((c) => c - 1), 1000);
      return () => clearTimeout(t);
    }
  }, [pwdOtpCooldown]);

  useEffect(() => {
    if (recoveryCooldown > 0) {
      const t = setTimeout(() => setRecoveryCooldown((c) => c - 1), 1000);
      return () => clearTimeout(t);
    }
  }, [recoveryCooldown]);

  // ---------------------------------------------------------------------------
  // Profile Update Actions
  // ---------------------------------------------------------------------------
  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!editFullName.trim()) {
      toast.danger('Full name cannot be blank.');
      return;
    }
    setSavingProfile(true);
    try {
      const res = await profileApi.updateProfile({
        full_name: editFullName.trim(),
        phone_number: editPhone.trim(),
      });
      if (res.ok && res.data?.profile) {
        setProfile(res.data.profile);
        setIsEditingProfile(false);
        // Sync with local session user
        const curr = getCurrentUser();
        if (curr) {
          setStoredUser({
            ...curr,
            full_name: res.data.profile.full_name,
            phone_number: res.data.profile.phone_number,
          });
        }
        toast.success('Personal profile information saved successfully.');
      } else {
        toast.danger(res.error?.message || 'Failed to update profile.');
      }
    } catch {
      toast.danger('Network error updating profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Password Change Actions
  // ---------------------------------------------------------------------------
  const handleRequestPasswordOtp = async () => {
    setSendingPwdOtp(true);
    try {
      const res = await profileApi.requestPasswordOtp();
      if (res.ok) {
        setPwdStep('verify');
        setPwdOtpCooldown(60);
        toast.success(`Verification code dispatched to ${profile?.email}`);
      } else {
        toast.danger(res.error?.message || 'Could not send verification code.');
      }
    } catch {
      toast.danger('Network error dispatching OTP.');
    } finally {
      setSendingPwdOtp(false);
    }
  };

  const handleVerifyPasswordOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!pwdOtp.trim() || pwdOtp.trim().length !== 6) {
      toast.danger('Please enter the 6-digit numeric verification code.');
      return;
    }
    setVerifyingPwdOtp(true);
    try {
      const res = await profileApi.verifyPasswordOtp(pwdOtp.trim());
      if (res.ok && res.data?.ticket) {
        setPwdTicket(res.data.ticket);
        setPwdStep('new_password');
        toast.success('Code verified. You may now create your new password.');
      } else {
        toast.danger(res.error?.message || 'Invalid or expired code.');
      }
    } catch {
      toast.danger('Network error verifying code.');
    } finally {
      setVerifyingPwdOtp(false);
    }
  };

  const handleConfirmPasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.danger('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.danger('Passwords do not match.');
      return;
    }

    setSavingNewPwd(true);
    try {
      const res = await profileApi.confirmPasswordChange({
        ticket: pwdTicket || undefined,
        otp: !pwdTicket ? pwdOtp.trim() : undefined,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });

      if (res.ok) {
        setPwdStep('done');
        setNewPassword('');
        setConfirmPassword('');
        setPwdOtp('');
        setPwdTicket('');
        toast.success('Account password updated securely.');
        loadProfile();
      } else {
        toast.danger(res.error?.message || 'Failed to update password.');
      }
    } catch {
      toast.danger('Network error updating password.');
    } finally {
      setSavingNewPwd(false);
    }
  };

  const resetPasswordWizard = () => {
    setPwdStep('request');
    setPwdOtp('');
    setPwdTicket('');
    setNewPassword('');
    setConfirmPassword('');
  };

  // Password Strength Indicators
  const pwdHasLength = newPassword.length >= 8;
  const pwdHasUpper = /[A-Z]/.test(newPassword);
  const pwdHasLower = /[a-z]/.test(newPassword);
  const pwdHasNumberOrSymbol = /[\d\W]/.test(newPassword);
  const pwdMatches = newPassword.length > 0 && newPassword === confirmPassword;
  const pwdAllMet = pwdHasLength && pwdHasUpper && pwdHasLower && pwdHasNumberOrSymbol && pwdMatches;

  // ---------------------------------------------------------------------------
  // Authenticator (TOTP) Management Actions
  // ---------------------------------------------------------------------------
  const handleStartEnroll = async () => {
    setMfaLoading(true);
    try {
      const res = await mfaApi.startEnroll();
      if (res.ok && res.data) {
        setMfaSetupSecret(res.data.secret);
        setMfaDigits(Array(6).fill(''));
        const qr = await QRCode.toDataURL(res.data.provisioning_uri, {
          width: 220,
          margin: 1,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        setMfaQrUrl(qr);
        setMfaAction('enroll');
        setTimeout(() => mfaInputRefs.current[0]?.focus(), 100);
      } else {
        toast.danger(res.error?.message || 'Could not initiate authenticator setup.');
      }
    } catch {
      toast.danger('Failed to generate authenticator QR code.');
    } finally {
      setMfaLoading(false);
    }
  };

  const handleStartReplace = async () => {
    if (!currentTotpCode.trim() && !recoveryTicket) {
      toast.danger('Please provide your current authenticator code or verify via email recovery.');
      return;
    }
    setMfaLoading(true);
    try {
      const res = await mfaApi.replaceStart({
        current_code: currentTotpCode.trim() || undefined,
        recovery_ticket: recoveryTicket || undefined,
      });

      if (res.ok && res.data) {
        setMfaSetupSecret(res.data.secret);
        setMfaDigits(Array(6).fill(''));
        const qr = await QRCode.toDataURL(res.data.provisioning_uri, {
          width: 220,
          margin: 1,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        setMfaQrUrl(qr);
        setMfaAction('enroll');
        setCurrentTotpCode('');
        setRecoveryTicket('');
        toast.success('Replacement initiated. Scan the new QR code in your authenticator.');
        setTimeout(() => mfaInputRefs.current[0]?.focus(), 100);
      } else {
        toast.danger(res.error?.message || 'Failed to initiate replacement.');
      }
    } catch {
      toast.danger('Network error initiating replacement.');
    } finally {
      setMfaLoading(false);
    }
  };

  const handleConfirmEnroll = async (e: FormEvent) => {
    e.preventDefault();
    const code = mfaDigits.join('');
    if (code.length !== 6) {
      toast.danger('Please enter all 6 numeric digits from your authenticator app.');
      return;
    }
    setMfaLoading(true);
    try {
      const res = await mfaApi.confirmEnroll(code);
      if (res.ok && res.data) {
        setMfaRecoveryCodes(res.data.recovery_codes || []);
        setMfaAction('none');
        toast.success('Authenticator app paired and active!');
        loadProfile();
      } else {
        toast.danger(res.error?.message || 'Invalid authenticator code. Check your device clock.');
      }
    } catch {
      toast.danger('Network error confirming authenticator enrollment.');
    } finally {
      setMfaLoading(false);
    }
  };

  const handleDisableMfa = async (e: FormEvent) => {
    e.preventDefault();
    setMfaLoading(true);
    try {
      const res = await mfaApi.disable({
        code: disableMethod === 'code' ? currentTotpCode.trim() : undefined,
        recovery_code: disableMethod === 'recovery_code' ? disableRecoveryCode.trim() : undefined,
        recovery_ticket: disableMethod === 'email_otp' ? recoveryTicket : undefined,
      });

      if (res.ok) {
        toast.success('Two-factor authenticator has been disabled.');
        setMfaAction('none');
        setCurrentTotpCode('');
        setDisableRecoveryCode('');
        setRecoveryTicket('');
        loadProfile();
      } else {
        toast.danger(res.error?.message || 'Failed to disable authenticator.');
      }
    } catch {
      toast.danger('Network error disabling authenticator.');
    } finally {
      setMfaLoading(false);
    }
  };

  // Emergency Recovery Actions
  const handleRequestRecoveryOtp = async () => {
    setSendingRecoveryOtp(true);
    try {
      const res = await mfaApi.requestRecoveryOtp();
      if (res.ok) {
        setRecoveryCooldown(60);
        toast.success(`Emergency recovery code dispatched to ${profile?.email}`);
      } else {
        toast.danger(res.error?.message || 'Could not send recovery code.');
      }
    } catch {
      toast.danger('Network error dispatching recovery OTP.');
    } finally {
      setSendingRecoveryOtp(false);
    }
  };

  const handleVerifyRecoveryOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!recoveryOtp.trim() || recoveryOtp.trim().length !== 6) {
      toast.danger('Please enter the 6-digit recovery code.');
      return;
    }
    setVerifyingRecoveryOtp(true);
    try {
      const res = await mfaApi.verifyRecoveryOtp(recoveryOtp.trim());
      if (res.ok && res.data?.ticket) {
        setRecoveryTicket(res.data.ticket);
        toast.success('Emergency recovery verification successful!');
      } else {
        toast.danger(res.error?.message || 'Invalid or expired recovery code.');
      }
    } catch {
      toast.danger('Network error verifying recovery code.');
    } finally {
      setVerifyingRecoveryOtp(false);
    }
  };

  // Digit input handling for 6-box TOTP
  const handleMfaDigitChange = (idx: number, val: string) => {
    const cleaned = val.replace(/\D/g, '');
    if (!cleaned) {
      setMfaDigits((prev) => prev.map((d, i) => (i === idx ? '' : d)));
      return;
    }
    if (cleaned.length > 1) {
      const parts = cleaned.slice(0, 6).split('');
      setMfaDigits((prev) => {
        const next = [...prev];
        parts.forEach((p, i) => {
          if (idx + i < 6) next[idx + i] = p;
        });
        return next;
      });
      const nextIdx = Math.min(idx + parts.length, 5);
      mfaInputRefs.current[nextIdx]?.focus();
      return;
    }
    setMfaDigits((prev) => prev.map((d, i) => (i === idx ? cleaned : d)));
    if (idx < 5) mfaInputRefs.current[idx + 1]?.focus();
  };

  const handleMfaDigitKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !mfaDigits[idx] && idx > 0) {
      mfaInputRefs.current[idx - 1]?.focus();
    }
  };

  // ---------------------------------------------------------------------------
  // RENDER
  // ---------------------------------------------------------------------------
  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-slate-500">
          <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
          <p className="text-sm font-semibold">Loading profile & security settings…</p>
        </div>
      </div>
    );
  }

  const roleLabel = profile?.role
    ? profile.role.replace('_', ' ')
    : 'Staff';

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16">
      {/* 1. Header Profile Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <div className="h-20 w-20 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white flex items-center justify-center font-bold text-2xl shadow-md border-2 border-white ring-2 ring-blue-100">
              {profile?.full_name ? profile.full_name.slice(0, 2).toUpperCase() : 'AM'}
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{profile?.full_name}</h1>
                <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                  {roleLabel}
                </span>
                <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                  {statusBadge || 'AUTONOMOUS'}
                </span>
              </div>
              <div className="mt-1 flex items-center gap-3 text-sm text-slate-600 flex-wrap">
                <span className="flex items-center gap-1.5 font-mono text-xs">
                  <Mail className="h-3.5 w-3.5 text-slate-400" />
                  {profile?.email}
                </span>
                <span>•</span>
                <span className="flex items-center gap-1 text-emerald-700 font-medium text-xs">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  Verified Institutional Account
                </span>
                {profile?.department_details?.name && (
                  <>
                    <span>•</span>
                    <span className="flex items-center gap-1 text-slate-600 text-xs">
                      <Building2 className="h-3.5 w-3.5 text-slate-400" />
                      {profile.department_details.name}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <div className="flex flex-col items-end text-xs text-slate-500">
              <span className="font-semibold text-slate-700">{institutionName || 'GCOE Kolhapur'}</span>
              <span>Account Status: <strong className="text-emerald-700 font-bold">Active</strong></span>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mt-6 border-t border-slate-100 pt-3 flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={cn(
              'px-4 py-2 rounded-lg text-sm font-bold transition-all flex items-center gap-2',
              activeTab === 'overview'
                ? 'bg-blue-50 text-blue-700 border border-blue-200 shadow-2xs'
                : 'text-slate-600 hover:bg-slate-50'
            )}
          >
            <User className="h-4 w-4" />
            Personal Information
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('password')}
            className={cn(
              'px-4 py-2 rounded-lg text-sm font-bold transition-all flex items-center gap-2',
              activeTab === 'password'
                ? 'bg-blue-50 text-blue-700 border border-blue-200 shadow-2xs'
                : 'text-slate-600 hover:bg-slate-50'
            )}
          >
            <KeyRound className="h-4 w-4" />
            Change Password
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('authenticator')}
            className={cn(
              'px-4 py-2 rounded-lg text-sm font-bold transition-all flex items-center gap-2',
              activeTab === 'authenticator'
                ? 'bg-blue-50 text-blue-700 border border-blue-200 shadow-2xs'
                : 'text-slate-600 hover:bg-slate-50'
            )}
          >
            <Smartphone className="h-4 w-4" />
            Two-Factor Authenticator
            {mfaStatus.isEnabled ? (
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
            ) : (
              <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.2 rounded bg-amber-100 text-amber-800">
                Setup
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('activity')}
            className={cn(
              'px-4 py-2 rounded-lg text-sm font-bold transition-all flex items-center gap-2',
              activeTab === 'activity'
                ? 'bg-blue-50 text-blue-700 border border-blue-200 shadow-2xs'
                : 'text-slate-600 hover:bg-slate-50'
            )}
          >
            <History className="h-4 w-4" />
            Security Activity
          </button>
        </div>
      </div>

      {/* 2. TAB CONTENT: OVERVIEW (Personal Info) */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="md:col-span-2 space-y-6">
            <SettingsCard title="Personal Information" subtitle="Your official institutional profile record and contact details.">
              {isEditingProfile ? (
                <form onSubmit={handleSaveProfile} className="space-y-4">
                  <Field label="Full Name" required hint="Official academic name appearing on attendance and reports">
                    {(id) => (
                      <Input
                        id={id}
                        value={editFullName}
                        onChange={(e) => setEditFullName(e.target.value)}
                        required
                        className="font-medium"
                      />
                    )}
                  </Field>

                  <Field label="Phone / Mobile Number" hint="Used for institutional alerts and critical recovery">
                    {(id) => (
                      <Input
                        id={id}
                        type="tel"
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                      />
                    )}
                  </Field>

                  <div className="flex items-center gap-3 pt-2">
                    <Button type="submit" disabled={savingProfile}>
                      {savingProfile && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
                      Save Profile Details
                    </Button>
                    <Button variant="ghost" onClick={() => setIsEditingProfile(false)} disabled={savingProfile}>
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="p-3.5 rounded-xl border border-slate-100 bg-slate-50/60">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Full Name</div>
                      <div className="mt-1 font-semibold text-slate-900 text-sm">{profile?.full_name}</div>
                    </div>
                    <div className="p-3.5 rounded-xl border border-slate-100 bg-slate-50/60">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Institutional Email</div>
                      <div className="mt-1 font-mono text-slate-900 text-xs truncate">{profile?.email}</div>
                    </div>
                    <div className="p-3.5 rounded-xl border border-slate-100 bg-slate-50/60">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Phone Number</div>
                      <div className="mt-1 font-medium text-slate-900 text-sm">
                        {profile?.phone_number || <span className="text-slate-400 italic">Not configured</span>}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl border border-slate-100 bg-slate-50/60">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Institutional Role</div>
                      <div className="mt-1 font-bold text-blue-700 text-sm">{roleLabel}</div>
                    </div>
                  </div>

                  <div className="pt-2 flex justify-end">
                    <Button variant="secondary" onClick={() => setIsEditingProfile(true)}>
                      Edit Personal Details
                    </Button>
                  </div>
                </div>
              )}
            </SettingsCard>

            <SettingsCard title="Institutional Affiliation" subtitle="College, department, and academic programme mapping.">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl border border-slate-100 bg-slate-50/60">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">College / Institution</div>
                  <div className="mt-1 font-semibold text-slate-900 text-sm">{profile?.institution_details?.name || institutionName}</div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                    <span className="font-mono font-bold text-slate-700">{profile?.institution_details?.code || shortName}</span>
                    <span>•</span>
                    <span className="text-blue-700 font-semibold">{profile?.institution_details?.status_badge || statusBadge}</span>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-100 bg-slate-50/60">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Assigned Department</div>
                  <div className="mt-1 font-semibold text-slate-900 text-sm">
                    {profile?.department_details?.name || 'Institutional Allocation'}
                  </div>
                  {profile?.department_details?.code && (
                    <div className="mt-1 text-xs text-slate-500 font-mono">
                      Dept Code: <strong>{profile.department_details.code}</strong>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 p-3 rounded-lg bg-amber-50/70 border border-amber-200/80 text-amber-900 text-xs leading-relaxed">
                Institutional affiliation, departmental assignments, and role scopes are managed strictly by the Dean of Academics and Institute Administrators in compliance with statutory records.
              </div>
            </SettingsCard>
          </div>

          {/* Side Security Summary Card */}
          <div className="space-y-6">
            <SettingsCard title="Account Security Posture">
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <Smartphone className={cn('h-5 w-5', mfaStatus.isEnabled ? 'text-emerald-600' : 'text-slate-400')} />
                    <div>
                      <div className="text-xs font-bold text-slate-900">Authenticator (2FA)</div>
                      <div className="text-[11px] text-slate-500">{mfaStatus.isEnabled ? 'Active protection' : 'Not configured'}</div>
                    </div>
                  </div>
                  <Pill tone={mfaStatus.isEnabled ? 'green' : 'amber'}>
                    {mfaStatus.isEnabled ? 'Enabled' : 'Disabled'}
                  </Pill>
                </div>

                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <KeyRound className="h-5 w-5 text-blue-600" />
                    <div>
                      <div className="text-xs font-bold text-slate-900">Password Status</div>
                      <div className="text-[11px] text-slate-500">
                        {profile?.has_usable_password ? 'Password set' : 'Email OTP only'}
                      </div>
                    </div>
                  </div>
                  <Pill tone={profile?.has_usable_password ? 'info' : 'gray'}>
                    {profile?.has_usable_password ? 'Configured' : 'OTP Only'}
                  </Pill>
                </div>

                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <Clock className="h-5 w-5 text-slate-400" />
                    <div>
                      <div className="text-xs font-bold text-slate-900">Last Password Change</div>
                      <div className="text-[11px] text-slate-500">
                        {profile?.last_password_changed_at
                          ? fmtLongDate(profile.last_password_changed_at)
                          : 'Initial setup'}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex flex-col gap-2">
                  <Button
                    variant="secondary"
                    className="w-full justify-center text-xs"
                    onClick={() => setActiveTab('password')}
                  >
                    Change Account Password
                  </Button>
                  <Button
                    variant="secondary"
                    className="w-full justify-center text-xs"
                    onClick={() => setActiveTab('authenticator')}
                  >
                    Manage 2FA Authenticator
                  </Button>
                </div>
              </div>
            </SettingsCard>
          </div>
        </div>
      )}

      {/* 3. TAB CONTENT: CHANGE PASSWORD (via Email OTP) */}
      {activeTab === 'password' && (
        <SettingsCard
          title="Change Account Password"
          subtitle="Password modifications require verified Email OTP authorization dispatched to your registered institutional inbox."
        >
          {pwdStep === 'request' && (
            <div className="space-y-6 max-w-xl">
              <Banner tone="info">
                <strong>Two-Factor Password Verification:</strong> For institutional security, changing your password requires completing an Email verification challenge sent to <strong>{profile?.email}</strong>.
              </Banner>

              <div className="space-y-3 p-4 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-700">
                <div className="font-semibold text-slate-900">Before proceeding:</div>
                <ul className="list-disc list-inside space-y-1 text-xs text-slate-600">
                  <li>You will receive a single-use 6-digit numeric access code.</li>
                  <li>The verification code remains valid for exactly <strong>10 minutes</strong>.</li>
                  <li>New passwords must be at least 8 characters and include uppercase, lowercase, and numbers/symbols.</li>
                </ul>
              </div>

              <Button onClick={handleRequestPasswordOtp} disabled={sendingPwdOtp}>
                {sendingPwdOtp ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    Dispatching verification code…
                  </>
                ) : (
                  <>
                    <Mail className="h-4 w-4 mr-2" />
                    Send Verification Code to {profile?.email}
                  </>
                )}
              </Button>
            </div>
          )}

          {pwdStep === 'verify' && (
            <form onSubmit={handleVerifyPasswordOtp} className="space-y-6 max-w-md">
              <Banner tone="amber">
                A 6-digit verification code was transmitted to <strong>{profile?.email}</strong>. Please check your inbox.
              </Banner>

              <Field
                label="6-Digit Verification Code"
                hint="Enter the code sent to your email"
                required
              >
                {(id) => (
                  <Input
                    id={id}
                    type="text"
                    maxLength={6}
                    value={pwdOtp}
                    onChange={(e) => setPwdOtp(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="font-mono text-2xl tracking-widest text-center font-bold"
                    autoFocus
                  />
                )}
              </Field>

              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Didn't receive the email?</span>
                <button
                  type="button"
                  onClick={handleRequestPasswordOtp}
                  disabled={pwdOtpCooldown > 0 || sendingPwdOtp}
                  className={cn(
                    'font-bold transition-colors',
                    pwdOtpCooldown > 0
                      ? 'text-slate-400 cursor-not-allowed'
                      : 'text-blue-600 hover:text-blue-800 underline'
                  )}
                >
                  {pwdOtpCooldown > 0 ? `Resend in ${pwdOtpCooldown}s` : 'Resend Code'}
                </button>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <Button type="submit" disabled={verifyingPwdOtp || pwdOtp.length !== 6}>
                  {verifyingPwdOtp && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
                  Verify Code & Continue
                </Button>
                <Button variant="ghost" onClick={resetPasswordWizard}>
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {pwdStep === 'new_password' && (
            <form onSubmit={handleConfirmPasswordChange} className="space-y-6 max-w-lg">
              <Banner tone="green">
                Email verification confirmed! Create your new institutional password.
              </Banner>

              <Field label="New Password" required hint="Must meet institutional complexity standards">
                {(id) => (
                  <div className="relative">
                    <Input
                      id={id}
                      type={showNewPwd ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      className="pr-10"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPwd((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showNewPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                )}
              </Field>

              <Field label="Confirm New Password" required>
                {(id) => (
                  <div className="relative">
                    <Input
                      id={id}
                      type={showConfirmPwd ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPwd((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showConfirmPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                )}
              </Field>

              {/* Password Policy Checklist */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs space-y-1.5">
                <div className="font-bold text-slate-700 mb-1">Security Requirements:</div>
                <div className={cn('flex items-center gap-1.5', pwdHasLength ? 'text-emerald-700' : 'text-slate-500')}>
                  {pwdHasLength ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <span className="h-1.5 w-1.5 rounded-full bg-slate-300 ml-1 mr-1" />}
                  At least 8 characters in length
                </div>
                <div className={cn('flex items-center gap-1.5', pwdHasUpper ? 'text-emerald-700' : 'text-slate-500')}>
                  {pwdHasUpper ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <span className="h-1.5 w-1.5 rounded-full bg-slate-300 ml-1 mr-1" />}
                  At least one uppercase letter (A-Z)
                </div>
                <div className={cn('flex items-center gap-1.5', pwdHasLower ? 'text-emerald-700' : 'text-slate-500')}>
                  {pwdHasLower ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <span className="h-1.5 w-1.5 rounded-full bg-slate-300 ml-1 mr-1" />}
                  At least one lowercase letter (a-z)
                </div>
                <div className={cn('flex items-center gap-1.5', pwdHasNumberOrSymbol ? 'text-emerald-700' : 'text-slate-500')}>
                  {pwdHasNumberOrSymbol ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <span className="h-1.5 w-1.5 rounded-full bg-slate-300 ml-1 mr-1" />}
                  At least one number or special character (0-9, !@#$%)
                </div>
                <div className={cn('flex items-center gap-1.5', pwdMatches ? 'text-emerald-700' : 'text-slate-500')}>
                  {pwdMatches ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <span className="h-1.5 w-1.5 rounded-full bg-slate-300 ml-1 mr-1" />}
                  Passwords match
                </div>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <Button type="submit" disabled={savingNewPwd || !pwdAllMet}>
                  {savingNewPwd && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
                  Save New Password
                </Button>
                <Button variant="ghost" onClick={resetPasswordWizard}>
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {pwdStep === 'done' && (
            <div className="space-y-5 max-w-md p-6 rounded-2xl border border-emerald-200 bg-emerald-50/70 text-center">
              <div className="h-14 w-14 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900">Password Changed Successfully</h3>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Your new password has been securely stored. An audit entry and security notification have been dispatched to your institutional inbox.
                </p>
              </div>
              <Button onClick={resetPasswordWizard} className="mx-auto">
                Return to Password Section
              </Button>
            </div>
          )}
        </SettingsCard>
      )}

      {/* 4. TAB CONTENT: AUTHENTICATOR (TOTP) MANAGEMENT */}
      {activeTab === 'authenticator' && (
        <div className="space-y-6">
          <SettingsCard
            title="Two-Factor Authenticator (TOTP)"
            subtitle="Add high-assurance protection against unauthorized access using Google Authenticator, Microsoft Authenticator, or 1Password."
          >
            {/* Status Overview */}
            <div className="p-5 rounded-2xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className={cn(
                  'h-12 w-12 rounded-xl flex items-center justify-center',
                  mfaStatus.isEnabled ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                )}>
                  {mfaStatus.isEnabled ? <ShieldCheck className="h-6 w-6" /> : <ShieldAlert className="h-6 w-6" />}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 text-base">
                      {mfaStatus.isEnabled ? 'Authenticator Active' : 'Authenticator Disabled'}
                    </span>
                    <Pill tone={mfaStatus.isEnabled ? 'green' : 'gray'}>
                      {mfaStatus.isEnabled ? 'Active' : 'Unconfigured'}
                    </Pill>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {mfaStatus.isEnabled
                      ? `Enrolled using RFC 6238 TOTP (${mfaStatus.remainingCodes} backup recovery codes remaining)`
                      : 'Password and OTP sign-in will not require a second factor'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {!mfaStatus.isEnabled ? (
                  <Button onClick={handleStartEnroll} disabled={mfaLoading}>
                    {mfaLoading ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Smartphone className="h-4 w-4 mr-1.5" />}
                    Set Up Authenticator
                  </Button>
                ) : (
                  <>
                    <Button variant="secondary" onClick={() => setMfaAction('replace')} disabled={mfaLoading}>
                      <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                      Replace Device
                    </Button>
                    <Button variant="danger" onClick={() => setMfaAction('disable')} disabled={mfaLoading}>
                      <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                      Disable
                    </Button>
                  </>
                )}
              </div>
            </div>

            {/* Emergency Recovery Section */}
            {mfaStatus.isEnabled && (
              <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-semibold">Lost access to your authenticator application?</strong>
                    <p className="mt-0.5 text-amber-800">
                      You can request an emergency recovery code to your registered institutional email to disable or pair a new device without lockout.
                    </p>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  className="bg-white border border-amber-300 text-amber-900 shrink-0"
                  onClick={() => setMfaAction('recovery')}
                >
                  Start Email Recovery
                </Button>
              </div>
            )}
          </SettingsCard>

          {/* Action Modals / Wizards */}

          {/* Modal A: Setup / Replace Enrollment Step */}
          {mfaAction === 'enroll' && (
            <SettingsCard title="Scan Authenticator QR Code" subtitle="Pair your device using Google Authenticator or Microsoft Authenticator.">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
                <div className="flex flex-col items-center p-4 bg-white rounded-2xl border border-slate-200 shadow-2xs">
                  {mfaQrUrl ? (
                    <img src={mfaQrUrl} alt="Authenticator QR Code" className="h-52 w-52 rounded-xl" />
                  ) : (
                    <div className="h-52 w-52 flex items-center justify-center bg-slate-50 rounded-xl">
                      <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
                    </div>
                  )}
                  <div className="mt-3 text-center">
                    <span className="text-xs text-slate-500 font-medium">Scan with camera in your Authenticator app</span>
                  </div>
                </div>

                <div className="space-y-5">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Manual Setup Key</div>
                    <div className="mt-1 flex items-center gap-2">
                      <code className="bg-slate-100 px-3 py-2 rounded-lg font-mono text-sm text-slate-800 font-bold tracking-wider select-all break-all">
                        {mfaSetupSecret}
                      </code>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          navigator.clipboard.writeText(mfaSetupSecret);
                          setCopiedSecret(true);
                          setTimeout(() => setCopiedSecret(false), 2000);
                        }}
                      >
                        {copiedSecret ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      </Button>
                    </div>
                  </div>

                  <form onSubmit={handleConfirmEnroll} className="space-y-4">
                    <div className="text-xs font-bold text-slate-700">
                      Enter the 6-digit code shown in your authenticator:
                    </div>
                    <div className="flex items-center gap-2">
                      {mfaDigits.map((digit, i) => (
                        <input
                          key={i}
                          ref={(el) => (mfaInputRefs.current[i] = el)}
                          type="text"
                          maxLength={6}
                          value={digit}
                          onChange={(e) => handleMfaDigitChange(i, e.target.value)}
                          onKeyDown={(e) => handleMfaDigitKeyDown(i, e)}
                          className="h-12 w-11 text-center font-mono text-xl font-bold rounded-lg border border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                        />
                      ))}
                    </div>

                    <div className="flex items-center gap-3 pt-2">
                      <Button type="submit" disabled={mfaLoading || mfaDigits.join('').length !== 6}>
                        {mfaLoading && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
                        Confirm &amp; Enable
                      </Button>
                      <Button variant="ghost" onClick={() => setMfaAction('none')}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                </div>
              </div>
            </SettingsCard>
          )}

          {/* Modal B: Replace Device Verification */}
          {mfaAction === 'replace' && (
            <SettingsCard title="Authorize Authenticator Replacement" subtitle="Verify your identity before enrolling a new authenticator.">
              <div className="space-y-5 max-w-md">
                <Banner tone="info">
                  Your current authenticator will remain active until you successfully scan and confirm the new device.
                </Banner>

                {recoveryTicket ? (
                  <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-xs text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 inline mr-1 text-emerald-600" />
                    Authorized via Emergency Email OTP Recovery Ticket.
                  </div>
                ) : (
                  <Field label="Current 6-Digit Authenticator Code" required hint="Code from your existing authenticator app">
                    {(id) => (
                      <Input
                        id={id}
                        type="text"
                        maxLength={6}
                        value={currentTotpCode}
                        onChange={(e) => setCurrentTotpCode(e.target.value.replace(/\D/g, ''))}
                        placeholder="123456"
                        className="font-mono text-xl tracking-widest text-center font-bold"
                        autoFocus
                      />
                    )}
                  </Field>
                )}

                {!recoveryTicket && (
                  <div className="text-xs text-slate-500">
                    Lost your current device?{' '}
                    <button
                      type="button"
                      onClick={() => setMfaAction('recovery')}
                      className="font-bold text-blue-600 hover:text-blue-800 underline"
                    >
                      Use Email Recovery
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-3 pt-2">
                  <Button onClick={handleStartReplace} disabled={mfaLoading || (!currentTotpCode && !recoveryTicket)}>
                    {mfaLoading && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
                    Proceed to Scan New QR Code
                  </Button>
                  <Button variant="ghost" onClick={() => setMfaAction('none')}>
                    Cancel
                  </Button>
                </div>
              </div>
            </SettingsCard>
          )}

          {/* Modal C: Disable Authenticator Confirmation */}
          {mfaAction === 'disable' && (
            <SettingsCard title="Disable Two-Factor Authentication" subtitle="Requires verification using your existing authenticator, backup code, or email recovery.">
              <form onSubmit={handleDisableMfa} className="space-y-5 max-w-md">
                <Banner tone="red">
                  <strong>Warning:</strong> Disabling Two-Factor Authentication removes the second-factor barrier on your institutional account.
                </Banner>

                <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-lg text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setDisableMethod('code')}
                    className={cn('flex-1 py-1.5 rounded-md text-center transition-all', disableMethod === 'code' ? 'bg-white shadow-2xs font-bold text-slate-900' : 'text-slate-600')}
                  >
                    Authenticator Code
                  </button>
                  <button
                    type="button"
                    onClick={() => setDisableMethod('recovery_code')}
                    className={cn('flex-1 py-1.5 rounded-md text-center transition-all', disableMethod === 'recovery_code' ? 'bg-white shadow-2xs font-bold text-slate-900' : 'text-slate-600')}
                  >
                    Backup Code
                  </button>
                  <button
                    type="button"
                    onClick={() => setDisableMethod('email_otp')}
                    className={cn('flex-1 py-1.5 rounded-md text-center transition-all', disableMethod === 'email_otp' ? 'bg-white shadow-2xs font-bold text-slate-900' : 'text-slate-600')}
                  >
                    Email Recovery
                  </button>
                </div>

                {disableMethod === 'code' && (
                  <Field label="6-Digit Authenticator Code" required>
                    {(id) => (
                      <Input
                        id={id}
                        type="text"
                        maxLength={6}
                        value={currentTotpCode}
                        onChange={(e) => setCurrentTotpCode(e.target.value.replace(/\D/g, ''))}
                        placeholder="123456"
                        className="font-mono text-xl tracking-widest text-center font-bold"
                        autoFocus
                      />
                    )}
                  </Field>
                )}

                {disableMethod === 'recovery_code' && (
                  <Field label="Backup Recovery Code" required hint="e.g. 9F2A-4B7C">
                    {(id) => (
                      <Input
                        id={id}
                        type="text"
                        value={disableRecoveryCode}
                        onChange={(e) => setDisableRecoveryCode(e.target.value.toUpperCase())}
                        placeholder="XXXX-XXXX"
                        className="font-mono text-center font-bold"
                        autoFocus
                      />
                    )}
                  </Field>
                )}

                {disableMethod === 'email_otp' && (
                  <div className="space-y-3">
                    {recoveryTicket ? (
                      <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                        <CheckCircle2 className="h-4 w-4 inline mr-1 text-emerald-600" />
                        Authorized via Verified Email Recovery Ticket.
                      </div>
                    ) : (
                      <Button type="button" variant="secondary" onClick={() => setMfaAction('recovery')} className="w-full">
                        Verify via Registered Email OTP First
                      </Button>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-3 pt-2">
                  <Button
                    type="submit"
                    variant="danger"
                    disabled={mfaLoading || (disableMethod === 'code' && !currentTotpCode) || (disableMethod === 'recovery_code' && !disableRecoveryCode) || (disableMethod === 'email_otp' && !recoveryTicket)}
                  >
                    {mfaLoading && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
                    Confirm &amp; Disable 2FA
                  </Button>
                  <Button variant="ghost" onClick={() => setMfaAction('none')}>
                    Cancel
                  </Button>
                </div>
              </form>
            </SettingsCard>
          )}

          {/* Modal D: Emergency Email Recovery */}
          {mfaAction === 'recovery' && (
            <SettingsCard title="Emergency Email Recovery" subtitle="Recover authenticator access using your registered institutional email.">
              <div className="space-y-6 max-w-md">
                <Banner tone="amber">
                  Dispatches a single-use emergency recovery code to <strong>{profile?.email}</strong>.
                </Banner>

                {!recoveryTicket ? (
                  <form onSubmit={handleVerifyRecoveryOtp} className="space-y-4">
                    <div className="flex items-center justify-between">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={handleRequestRecoveryOtp}
                        disabled={sendingRecoveryOtp || recoveryCooldown > 0}
                      >
                        {sendingRecoveryOtp ? (
                          <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                        ) : (
                          <Mail className="h-4 w-4 mr-1.5" />
                        )}
                        {recoveryCooldown > 0 ? `Resend code in ${recoveryCooldown}s` : 'Send Recovery Code'}
                      </Button>
                    </div>

                    <Field label="6-Digit Recovery Code" required hint="Enter code from your email">
                      {(id) => (
                        <Input
                          id={id}
                          type="text"
                          maxLength={6}
                          value={recoveryOtp}
                          onChange={(e) => setRecoveryOtp(e.target.value.replace(/\D/g, ''))}
                          placeholder="123456"
                          className="font-mono text-xl tracking-widest text-center font-bold"
                        />
                      )}
                    </Field>

                    <div className="flex items-center gap-3 pt-2">
                      <Button type="submit" disabled={verifyingRecoveryOtp || recoveryOtp.length !== 6}>
                        {verifyingRecoveryOtp && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
                        Verify Recovery Code
                      </Button>
                      <Button variant="ghost" onClick={() => setMfaAction('none')}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 space-y-1">
                      <div className="font-bold text-sm flex items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        Emergency Recovery Verified!
                      </div>
                      <p>You have an active authorization ticket to reconfigure or disable your lost authenticator.</p>
                    </div>

                    <div className="flex items-center gap-3">
                      <Button onClick={() => setMfaAction('replace')}>
                        Pair New Authenticator Device
                      </Button>
                      <Button variant="danger" onClick={() => setMfaAction('disable')}>
                        Disable Authenticator
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </SettingsCard>
          )}

          {/* Backup Recovery Codes Display */}
          {mfaRecoveryCodes.length > 0 && (
            <div className="p-6 rounded-2xl border border-emerald-200 bg-emerald-50/80 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-emerald-950 text-base flex items-center gap-2">
                    <FileKey className="h-5 w-5 text-emerald-700" />
                    Save Your Backup Recovery Codes
                  </h3>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    Store these single-use recovery codes in a secure location. They allow access if you lose your phone.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    navigator.clipboard.writeText(mfaRecoveryCodes.join('\n'));
                    setCopiedCodes(true);
                    setTimeout(() => setCopiedCodes(false), 2000);
                  }}
                >
                  {copiedCodes ? <Check className="h-3.5 w-3.5 mr-1 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 mr-1" />}
                  Copy All Codes
                </Button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                {mfaRecoveryCodes.map((code, idx) => (
                  <div key={idx} className="p-2.5 rounded-lg bg-white border border-emerald-200 font-mono text-center font-bold text-xs text-slate-800 shadow-2xs">
                    {code}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. TAB CONTENT: SECURITY ACTIVITY & AUDIT TRAIL */}
      {activeTab === 'activity' && (
        <SettingsCard
          title="Account Security Activity"
          subtitle="Immutable institutional audit logs tracking logins, credential updates, and security policy modifications."
        >
          {activity.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-sm">
              No recent security activity logged for this account.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500 font-bold uppercase tracking-wider">
                    <th className="py-3 px-4">Event Description</th>
                    <th className="py-3 px-4">Entity</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Client IP</th>
                    <th className="py-3 px-4">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {activity.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3 px-4 font-semibold text-slate-900">{item.reason}</td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-500">{item.entity_name}</td>
                      <td className="py-3 px-4">
                        <Pill tone={item.action_type === 'CREATE' ? 'info' : 'gray'}>
                          {item.action_type}
                        </Pill>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500">{item.client_ip || 'Internal'}</td>
                      <td className="py-3 px-4 text-slate-500">{fmtLongDate(item.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SettingsCard>
      )}
    </div>
  );
}
