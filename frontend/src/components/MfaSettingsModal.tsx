import { useEffect, useRef, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Check,
  Copy,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { mfaApi } from '../lib/api';
import { Banner, Button, Dialog } from './ui';
import { cn } from '../lib/format';

interface MfaSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

type Step = 'status' | 'enroll' | 'recovery_display' | 'disable_confirm';

export function MfaSettingsModal({ open, onClose }: MfaSettingsModalProps) {
  const [step, setStep] = useState<Step>('status');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  // Status state
  const [isEnabled, setIsEnabled] = useState(false);
  const [remainingCodes, setRemainingCodes] = useState(0);

  // Enrollment state
  const [setupSecret, setSetupSecret] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [enrollDigits, setEnrollDigits] = useState<string[]>(Array(6).fill(''));
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  // Disable state
  const [disableCode, setDisableCode] = useState('');

  const loadStatus = async () => {
    setLoading(true);
    setError(null);
    const res = await mfaApi.getStatus();
    setLoading(false);
    if (res.ok && res.data) {
      setIsEnabled(res.data.is_enabled);
      setRemainingCodes(res.data.recovery_codes_remaining);
    } else {
      setError(res.error?.message || 'Could not fetch authenticator status.');
    }
  };

  useEffect(() => {
    if (open) {
      setStep('status');
      setError(null);
      loadStatus();
    }
  }, [open]);

  const startEnrollment = async () => {
    setLoading(true);
    setError(null);
    const res = await mfaApi.startEnroll();
    setLoading(false);

    if (res.ok && res.data) {
      setSetupSecret(res.data.secret);
      setEnrollDigits(Array(6).fill(''));
      try {
        const url = await QRCode.toDataURL(res.data.provisioning_uri, {
          width: 220,
          margin: 1,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        setQrDataUrl(url);
        setStep('enroll');
        setTimeout(() => boxes.current[0]?.focus(), 50);
      } catch (err: any) {
        setError('Failed to generate QR code image.');
      }
    } else {
      setError(res.error?.message || 'Could not initiate authenticator setup.');
    }
  };

  const handleEnrollDigit = (idx: number, val: string) => {
    const cleaned = val.replace(/\D/g, '');
    if (!cleaned) {
      setEnrollDigits((prev) => prev.map((d, i) => (i === idx ? '' : d)));
      return;
    }

    if (cleaned.length > 1) {
      // Handles pasting or autofilling into any input box
      const chars = cleaned.slice(0, 6 - idx).split('');
      setEnrollDigits((prev) => {
        const next = [...prev];
        chars.forEach((c, offset) => {
          if (idx + offset < 6) next[idx + offset] = c;
        });
        return next;
      });
      setError(null);
      const nextFocus = Math.min(idx + chars.length, 5);
      boxes.current[nextFocus]?.focus();
      return;
    }

    // Single digit entry
    const digit = cleaned;
    setEnrollDigits((prev) => prev.map((d, i) => (i === idx ? digit : d)));
    setError(null);
    if (idx < 5) {
      boxes.current[idx + 1]?.focus();
    }
  };

  const handleEnrollKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (enrollDigits[idx]) {
        setEnrollDigits((prev) => prev.map((d, i) => (i === idx ? '' : d)));
      } else if (idx > 0) {
        setEnrollDigits((prev) => prev.map((d, i) => (i === idx - 1 ? '' : d)));
        boxes.current[idx - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      boxes.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < 5) {
      boxes.current[idx + 1]?.focus();
    }
  };

  const handleEnrollPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!text) return;
    const newDigits = Array(6).fill('');
    for (let i = 0; i < text.length && i < 6; i++) {
      newDigits[i] = text[i];
    }
    setEnrollDigits(newDigits);
    setError(null);
    const focusIdx = Math.min(text.length, 5);
    boxes.current[focusIdx]?.focus();
  };

  const confirmEnrollment = async (e: FormEvent) => {
    e.preventDefault();
    const code = enrollDigits.join('');
    if (code.length < 6) {
      setError('Please enter all 6 digits from your authenticator app.');
      return;
    }

    setLoading(true);
    setError(null);
    const res = await mfaApi.confirmEnroll(code);
    setLoading(false);

    if (res.ok && res.data?.recovery_codes) {
      setRecoveryCodes(res.data.recovery_codes);
      setIsEnabled(true);
      setRemainingCodes(res.data.recovery_codes.length);
      setStep('recovery_display');
    } else {
      setError(res.error?.message || 'Incorrect authenticator code. Check that your device clock is accurate.');
      setEnrollDigits(Array(6).fill(''));
      boxes.current[0]?.focus();
    }
  };

  const cancelEnrollment = async () => {
    await mfaApi.cancelEnroll();
    setStep('status');
    loadStatus();
  };

  const confirmDisable = async (e: FormEvent) => {
    e.preventDefault();
    if (!disableCode.trim()) {
      setError('Please enter your current authenticator code or a recovery code.');
      return;
    }

    setLoading(true);
    setError(null);
    const isRecovery = disableCode.includes('-') || disableCode.trim().length > 6;
    const res = await mfaApi.disable(
      isRecovery
        ? { recovery_code: disableCode.trim() }
        : { code: disableCode.trim() }
    );
    setLoading(false);

    if (res.ok) {
      setIsEnabled(false);
      setRemainingCodes(0);
      setDisableCode('');
      setStep('status');
    } else {
      setError(res.error?.message || 'Failed to disable authenticator.');
    }
  };

  const copyKey = () => {
    navigator.clipboard.writeText(setupSecret);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };

  const copyAllRecoveryCodes = () => {
    navigator.clipboard.writeText(recoveryCodes.join('\n'));
    setCopiedCodes(true);
    setTimeout(() => setCopiedCodes(false), 2000);
  };

  const isCodeComplete = enrollDigits.every((d) => /^\d$/.test(d));

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!loading) onClose();
      }}
      title="Authenticator Two-Factor Authentication (MFA)"
      wide
    >
      <div className="space-y-4 py-1 text-slate-900">
        {error && (
          <Banner tone="red" icon={<AlertCircle className="h-4 w-4" />}>
            {error}
          </Banner>
        )}

        {/* 1. STATUS STEP */}
        {step === 'status' && (
          <div className="space-y-5">
            <div className="flex items-start gap-4 p-4 rounded-xl border border-slate-200/90 bg-slate-50">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white shadow-xs border border-slate-200">
                {isEnabled ? (
                  <ShieldCheck className="h-7 w-7 text-emerald-600" />
                ) : (
                  <Shield className="h-7 w-7 text-slate-400" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-sm text-slate-900">
                    {isEnabled ? 'Authenticator Active' : 'Authenticator Disabled'}
                  </h3>
                  <span
                    className={cn(
                      'text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider',
                      isEnabled
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-slate-200/80 text-slate-600 border border-slate-300'
                    )}
                  >
                    {isEnabled ? 'Protected' : 'Optional'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  {isEnabled
                    ? 'Your account requires a 6-digit TOTP code from an authenticator app upon sign-in.'
                    : 'Secure your login by linking a standard TOTP app (Google Authenticator, Microsoft Authenticator, or 1Password).'}
                </p>
                {isEnabled && (
                  <p className="text-[11px] font-medium text-slate-600 mt-2">
                    Single-use recovery codes remaining:{' '}
                    <span className="font-bold text-slate-900 font-mono">{remainingCodes}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              {isEnabled ? (
                <Button
                  variant="danger"
                  onClick={() => {
                    setError(null);
                    setDisableCode('');
                    setStep('disable_confirm');
                  }}
                  disabled={loading}
                >
                  Disable Authenticator
                </Button>
              ) : (
                <Button variant="navy" onClick={startEnrollment} disabled={loading}>
                  {loading ? (
                    <span className="flex items-center gap-1.5">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Preparing setup…
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5">
                      <Smartphone className="h-4 w-4" /> Set Up Authenticator App
                    </span>
                  )}
                </Button>
              )}
            </div>
          </div>
        )}

        {/* 2. ENROLL STEP */}
        {step === 'enroll' && (
          <form onSubmit={confirmEnrollment} className="space-y-5">
            <div className="text-xs text-slate-500 leading-relaxed">
              Scan this QR code using <strong>Google Authenticator</strong>, <strong>Microsoft Authenticator</strong>, or any standard TOTP app.
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-5 p-4 rounded-xl border border-slate-200 bg-slate-50">
              {qrDataUrl ? (
                <div className="bg-white p-2 rounded-lg border border-slate-200 shadow-2xs shrink-0">
                  <img
                    src={qrDataUrl}
                    alt="Authenticator QR Code"
                    className="h-36 w-36 block rounded"
                  />
                </div>
              ) : (
                <div className="h-36 w-36 flex items-center justify-center bg-slate-100 rounded-lg">
                  <RefreshCw className="h-6 w-6 animate-spin text-slate-400" />
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
                  Manual Entry Key
                </span>
                <code className="block rounded bg-white px-3 py-1.5 font-mono text-xs font-bold text-slate-800 border border-slate-200 select-all break-all">
                  {setupSecret}
                </code>
                <button
                  type="button"
                  onClick={copyKey}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy hover:underline"
                >
                  {copiedKey ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" /> Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" /> Copy key
                    </>
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-2">
                Enter 6-digit confirmation code from your app
              </label>
              <div className="flex justify-between gap-2 max-w-xs mx-auto sm:mx-0">
                {enrollDigits.map((d, i) => (
                  <input
                    key={i}
                    ref={(el) => (boxes.current[i] = el)}
                    value={d}
                    disabled={loading}
                    onChange={(e) => handleEnrollDigit(i, e.target.value)}
                    onKeyDown={(e) => handleEnrollKeyDown(i, e)}
                    onPaste={handleEnrollPaste}
                    onFocus={(e) => e.target.select()}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    autoComplete={i === 0 ? 'one-time-code' : 'off'}
                    aria-label={`Authenticator Digit ${i + 1}`}
                    className={cn(
                      'h-11 w-11 rounded-lg border text-center text-lg font-bold font-mono text-slate-900 focus:outline-none transition-all',
                      error
                        ? 'border-red-400 focus:ring-2 focus:ring-red-200 text-red-600 bg-red-50/30'
                        : 'border-slate-300 focus:border-navy focus:ring-2 focus:ring-navy/20 bg-white',
                    )}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <Button type="button" variant="ghost" onClick={cancelEnrollment} disabled={loading}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="navy"
                disabled={loading || !isCodeComplete}
              >
                {loading ? 'Verifying…' : 'Activate Authenticator'}
              </Button>
            </div>
          </form>
        )}

        {/* 3. RECOVERY CODES DISPLAY STEP */}
        {step === 'recovery_display' && (
          <div className="space-y-5">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-sm font-bold text-emerald-900">Authenticator Setup Complete!</h4>
                <p className="text-xs text-emerald-700 mt-1 leading-relaxed">
                  Save these single-use recovery codes in a secure password manager. If you ever lose your phone, each code can be used once to access your account.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="grid grid-cols-2 gap-2 text-center">
                {recoveryCodes.map((rc, idx) => (
                  <div
                    key={idx}
                    className="rounded bg-white px-3 py-1.5 font-mono text-xs font-bold text-slate-800 border border-slate-200 select-all"
                  >
                    {rc}
                  </div>
                ))}
              </div>
              <div className="mt-3 flex justify-center">
                <Button type="button" size="sm" variant="secondary" onClick={copyAllRecoveryCodes}>
                  {copiedCodes ? (
                    <span className="flex items-center gap-1.5 text-emerald-700">
                      <Check className="h-3.5 w-3.5" /> Codes copied to clipboard
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5">
                      <Copy className="h-3.5 w-3.5" /> Copy all codes
                    </span>
                  )}
                </Button>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                variant="navy"
                onClick={() => {
                  setStep('status');
                  onClose();
                }}
              >
                I have saved my recovery codes
              </Button>
            </div>
          </div>
        )}

        {/* 4. DISABLE CONFIRMATION STEP */}
        {step === 'disable_confirm' && (
          <form onSubmit={confirmDisable} className="space-y-4">
            <div className="rounded-xl bg-red-50 border border-red-200 p-4 flex items-start gap-3">
              <ShieldAlert className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-sm font-bold text-red-900">Disable Two-Factor Authentication?</h4>
                <p className="text-xs text-red-700 mt-1 leading-relaxed">
                  Your account will no longer require an authenticator code during login. To verify your identity, enter your current 6-digit authenticator code or one of your recovery codes.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Current 6-digit code or recovery code
              </label>
              <input
                type="text"
                value={disableCode}
                onChange={(e) => setDisableCode(e.target.value)}
                placeholder="e.g. 123456 or ABCD-1234"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-800 focus:border-navy focus:outline-none focus:ring-2 focus:ring-navy/20"
                autoFocus
              />
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <Button type="button" variant="ghost" onClick={() => setStep('status')} disabled={loading}>
                Cancel
              </Button>
              <Button type="submit" variant="danger" disabled={loading}>
                {loading ? 'Disabling…' : 'Disable Authenticator'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
