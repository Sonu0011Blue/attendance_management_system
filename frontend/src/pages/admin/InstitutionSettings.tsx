import React, { useEffect, useState, useRef } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  Eye,
  FileImage,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Trash2,
  Upload,
} from 'lucide-react';
import { Card, PageHeader, Button, Input, Field, Logo, Dialog } from '../../components/ui';
import { cn } from '../../lib/format';
import { institutionsApi, type InstitutionSettings as IInstitutionSettings } from '../../lib/api';
import { useInstitution } from '../../context/InstitutionContext';

export default function InstitutionSettingsPage() {
  const { refreshInstitution, activeContextCode } = useInstitution();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [removingLogo, setRemovingLogo] = useState(false);

  const [settings, setSettings] = useState<IInstitutionSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);

  // Form Fields
  const [formData, setFormData] = useState({
    name: '',
    short_name: '',
    app_display_name: '',
    status_badge: '',
    active_department: '',
    brand_color: '#1E3A8A',
    footer_text: '',
    semester_type: 'Odd' as 'Odd' | 'Even' | 'Annual',
    semester_number: '',
    academic_year: '2026–27',
    session_start_date: '',
    session_end_date: '',
    statutory_attendance_threshold: 75.0,
    default_attendance_status: 'PRESENT' as 'PRESENT' | 'UNMARKED' | 'ABSENT',
    faculty_correction_window_hours: 24,
  });

  const [policyConfirmModalOpen, setPolicyConfirmModalOpen] = useState(false);

  // Client-side local logo preview (before or immediately after upload)
  const [localLogoPreview, setLocalLogoPreview] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadSettings = async () => {
    setLoading(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await institutionsApi.getSettings();
      if (res.ok && res.data?.settings) {
        const s = res.data.settings;
        setSettings(s);
        setFormData({
          name: s.name || '',
          short_name: s.short_name || '',
          app_display_name: s.app_display_name || '',
          status_badge: s.status_badge || '',
          active_department: s.active_department || '',
          brand_color: s.brand_color || '#1E3A8A',
          footer_text: s.footer_text || '',
          semester_type: s.semester_type || 'Odd',
          semester_number: s.semester_number || '',
          academic_year: s.academic_year || '2026–27',
          session_start_date: s.session_start_date || '',
          session_end_date: s.session_end_date || '',
          statutory_attendance_threshold: Number(s.statutory_attendance_threshold) || 75.0,
          default_attendance_status: (s.default_attendance_status as any) || 'PRESENT',
          faculty_correction_window_hours: Number(s.faculty_correction_window_hours) || 24,
        });
        setLocalLogoPreview(s.logo_url || null);
      } else {
        setError(res.error?.message || 'Failed to retrieve institutional configuration.');
      }
    } catch {
      setError('Communication error while loading settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, [activeContextCode]);

  const handleFieldChange = (field: string, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setSuccessMessage(null);
  };

  const handleReset = () => {
    if (!settings) return;
    setFormData({
      name: settings.name || '',
      short_name: settings.short_name || '',
      app_display_name: settings.app_display_name || '',
      status_badge: settings.status_badge || '',
      active_department: settings.active_department || '',
      brand_color: settings.brand_color || '#1E3A8A',
      footer_text: settings.footer_text || '',
      semester_type: settings.semester_type || 'Odd',
      semester_number: settings.semester_number || '',
      academic_year: settings.academic_year || '2026–27',
      session_start_date: settings.session_start_date || '',
      session_end_date: settings.session_end_date || '',
      statutory_attendance_threshold: Number(settings.statutory_attendance_threshold) || 75.0,
      default_attendance_status: (settings.default_attendance_status as any) || 'PRESENT',
      faculty_correction_window_hours: Number(settings.faculty_correction_window_hours) || 24,
    });
    setLocalLogoPreview(settings.logo_url || null);
    setSelectedFile(null);
    setLogoError(null);
    setSuccessMessage('Edits reverted to saved configuration.');
  };

  const handleSaveSettings = async (e?: React.FormEvent, skipPolicyConfirm = false) => {
    if (e) e.preventDefault();
    if (!formData.name.trim()) {
      setError('Institution full name cannot be blank.');
      return;
    }

    if (!skipPolicyConfirm && settings && settings.default_attendance_status && settings.default_attendance_status !== formData.default_attendance_status) {
      setPolicyConfirmModalOpen(true);
      return;
    }

    setSaving(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const payload: Partial<IInstitutionSettings> = {
        name: formData.name.trim(),
        short_name: formData.short_name.trim(),
        app_display_name: formData.app_display_name.trim(),
        status_badge: formData.status_badge.trim(),
        active_department: formData.active_department.trim(),
        brand_color: formData.brand_color.trim(),
        footer_text: formData.footer_text.trim(),
        semester_type: formData.semester_type,
        semester_number: formData.semester_number.trim(),
        academic_year: formData.academic_year.trim(),
        session_start_date: formData.session_start_date || null,
        session_end_date: formData.session_end_date || null,
        default_attendance_status: formData.default_attendance_status,
        statutory_attendance_threshold: Number(formData.statutory_attendance_threshold),
        faculty_correction_window_hours: Number(formData.faculty_correction_window_hours),
      };

      const res = await institutionsApi.updateSettings(payload);
      if (res.ok && res.data?.settings) {
        setSettings(res.data.settings);
        setPolicyConfirmModalOpen(false);
        setSuccessMessage('Institutional branding and academic configuration saved successfully.');
        await refreshInstitution();
      } else {
        setError(res.error?.message || 'Failed to save configuration.');
      }
    } catch (err: any) {
      setError(err?.message || 'Unexpected network failure while saving.');
    } finally {
      setSaving(false);
    }
  };

  // Logo file selection & validation
  const handleLogoFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLogoError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    // Check size limit: 2MB
    if (file.size > 2 * 1024 * 1024) {
      setLogoError(`File size (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds 2MB limit.`);
      return;
    }

    const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!validTypes.includes(file.type.toLowerCase())) {
      setLogoError('Supported formats: PNG, JPEG, WebP.');
      return;
    }

    setSelectedFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      setLocalLogoPreview(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleUploadLogo = async () => {
    if (!selectedFile) return;
    setUploadingLogo(true);
    setLogoError(null);
    try {
      const res = await institutionsApi.uploadLogo(selectedFile);
      if (res.ok && res.data?.logo_url) {
        setLocalLogoPreview(res.data.logo_url);
        if (settings) {
          setSettings({ ...settings, logo_url: res.data.logo_url });
        }
        setSelectedFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        setSuccessMessage('New college crest / logo published successfully.');
        await refreshInstitution();
      } else {
        setLogoError(res.error?.message || 'Failed to upload logo.');
      }
    } catch {
      setLogoError('Network failure during logo upload.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    if (!confirm('Are you sure you want to remove the custom logo and revert to the initials seal fallback?')) {
      return;
    }
    setRemovingLogo(true);
    setLogoError(null);
    try {
      const res = await institutionsApi.removeLogo();
      if (res.ok) {
        setLocalLogoPreview(null);
        if (settings) {
          setSettings({ ...settings, logo_url: '' });
        }
        setSelectedFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        setSuccessMessage('Logo removed. The application will render the initials seal fallback.');
        await refreshInstitution();
      } else {
        setLogoError(res.error?.message || 'Failed to remove logo.');
      }
    } catch {
      setLogoError('Network failure during logo removal.');
    } finally {
      setRemovingLogo(false);
    }
  };

  // Derived preview properties
  const previewTermLabel = `${formData.semester_type} semester ${formData.academic_year}`.trim();
  const previewFooter =
    formData.footer_text.trim() ||
    `${formData.name || 'Government College of Engineering, Kolhapur'} • Affiliated to Dr. Babasaheb Ambedkar Technological University`;

  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-slate-500">
          <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
          <p className="text-sm font-semibold">Loading institutional configuration…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <PageHeader
        title="Institution Branding & Academic Settings"
        subtitle={`Configure display identity, custom college crest, and active operational terms for ${settings?.name || 'the college'}. Changes persist across the entire system.`}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadSettings}
              disabled={loading || saving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <Button
              type="button"
              onClick={handleSaveSettings}
              disabled={saving}
              variant="navy"
              size="sm"
              className="shadow-xs gap-1.5"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save Configuration
            </Button>
          </div>
        }
      />

      {/* Global Alerts */}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <div className="flex items-center gap-2 font-bold">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
            Configuration Save Error
          </div>
          <p className="mt-1 text-red-700">{error}</p>
        </div>
      )}

      {successMessage && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <div className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            Configuration Applied
          </div>
          <p className="mt-1 text-emerald-700">{successMessage}</p>
        </div>
      )}

      {/* Grid: Settings on Left, Live Login Preview on Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Form: Branding & Academic Settings (7 Cols) */}
        <div className="lg:col-span-7 space-y-6">
          {/* Card 1: Institutional Branding */}
          <Card className="p-6 border-slate-200 shadow-xs space-y-5">
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Institution Identity & Branding</h3>
                <p className="text-xs text-slate-500">Official college display name, seal acronym, and primary department</p>
              </div>
            </div>

            <div className="space-y-4">
              <Field label="College / Institution Full Name" required>
                {(id) => (
                  <Input
                    id={id}
                    value={formData.name}
                    onChange={(e) => handleFieldChange('name', e.target.value)}
                    placeholder="e.g. Government College of Engineering, Kolhapur"
                    className="font-medium text-slate-900"
                  />
                )}
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Application Display Title" hint="Header branding title (e.g. GCOEK AMS)">
                  {(id) => (
                    <Input
                      id={id}
                      value={formData.app_display_name}
                      onChange={(e) => handleFieldChange('app_display_name', e.target.value)}
                      placeholder="e.g. GCOEK AMS"
                      className="font-bold text-slate-900"
                    />
                  )}
                </Field>

                <Field label="Institution Status / Type Badge" hint="Header badge (e.g. AUTONOMOUS, AFFILIATED)">
                  {(id) => (
                    <Input
                      id={id}
                      value={formData.status_badge}
                      onChange={(e) => handleFieldChange('status_badge', e.target.value)}
                      placeholder="e.g. AUTONOMOUS"
                      className="font-mono uppercase font-bold text-slate-800"
                    />
                  )}
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Short Name / Acronym" hint="Used in initials badge when no logo is uploaded">
                  {(id) => (
                    <Input
                      id={id}
                      value={formData.short_name}
                      onChange={(e) => handleFieldChange('short_name', e.target.value)}
                      placeholder="e.g. GCOE"
                      maxLength={15}
                      className="font-mono uppercase font-bold"
                    />
                  )}
                </Field>

                <Field label="Primary Brand Theme Color">
                  {(id) => (
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={formData.brand_color}
                        onChange={(e) => handleFieldChange('brand_color', e.target.value)}
                        className="h-10 w-12 rounded cursor-pointer border border-slate-200 bg-white p-0.5"
                      />
                      <Input
                        id={id}
                        value={formData.brand_color}
                        onChange={(e) => handleFieldChange('brand_color', e.target.value)}
                        placeholder="#1E3A8A"
                        className="font-mono text-sm uppercase flex-1"
                      />
                    </div>
                  )}
                </Field>
              </div>

              <Field label="Department or Programme Name">
                {(id) => (
                  <Input
                    id={id}
                    value={formData.active_department}
                    onChange={(e) => handleFieldChange('active_department', e.target.value)}
                    placeholder="e.g. Computer Science & Engineering"
                  />
                )}
              </Field>

              <Field label="Institutional Footer Text" hint="Appears on staff login page and statutory report exports">
                {(id) => (
                  <Input
                    id={id}
                    value={formData.footer_text}
                    onChange={(e) => handleFieldChange('footer_text', e.target.value)}
                    placeholder="e.g. Government College of Engineering, Kolhapur • Affiliated to Dr. BATU"
                  />
                )}
              </Field>
            </div>
          </Card>

          {/* Card 2: College Logo Management */}
          <Card className="p-6 border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                  <FileImage className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">College Crest / Logo</h3>
                  <p className="text-xs text-slate-500">Upload high-resolution college seal (PNG, JPEG, WebP, max 2MB)</p>
                </div>
              </div>
              {localLogoPreview ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Custom Crest Active
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
                  Initials Fallback Active
                </span>
              )}
            </div>

            {logoError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                <span>{logoError}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-center gap-5 p-4 rounded-xl border border-slate-100 bg-slate-50/60">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-xs p-1">
                <Logo size={64} light={false} src={localLogoPreview} shortName={formData.short_name || 'GCOE'} />
              </div>

              <div className="space-y-2 flex-1 text-center sm:text-left">
                <div className="text-xs font-medium text-slate-700">
                  {selectedFile ? (
                    <span className="font-bold text-blue-700">Selected: {selectedFile.name} ({(selectedFile.size / 1024).toFixed(0)} KB)</span>
                  ) : localLogoPreview ? (
                    <span>Custom institutional logo crest is currently rendered across all screens.</span>
                  ) : (
                    <span>No image uploaded. Rendering styled institutional initials badge.</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 justify-center sm:justify-start">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogoFileSelect}
                    className="hidden"
                    id="logo-upload-input"
                  />
                  <label
                    htmlFor="logo-upload-input"
                    className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Browse Image
                  </label>

                  {selectedFile && (
                    <button
                      type="button"
                      onClick={handleUploadLogo}
                      disabled={uploadingLogo}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {uploadingLogo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                      Publish Logo
                    </button>
                  )}

                  {localLogoPreview && (
                    <button
                      type="button"
                      onClick={handleRemoveLogo}
                      disabled={removingLogo}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      {removingLogo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                      Remove Logo
                    </button>
                  )}
                </div>
              </div>
            </div>
          </Card>

          {/* Card 3: Academic Configuration */}
          <Card className="p-6 border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700">
                <Calendar className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Academic Framework & Operational Term</h3>
                <p className="text-xs text-slate-500">Active semester type, academic session name, and calendar bounds</p>
              </div>
            </div>

            {/* Preservation Safeguard Banner */}
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 text-xs text-blue-900 flex items-start gap-2.5">
              <Info className="h-4 w-4 shrink-0 text-blue-700 mt-0.5" />
              <div className="leading-relaxed">
                <strong>Statutory Term Preservation (RULE-ATT-001):</strong> Modifying the active academic year or semester type sets the baseline for new timetables, upcoming sessions, and login display. <strong>All historical attendance ledgers, past lecture sessions, and prior term reports permanently preserve their original academic period.</strong>
              </div>
            </div>

            <div className="space-y-4 pt-1">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Semester Term Type
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Odd', 'Even', 'Annual'] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => handleFieldChange('semester_type', type)}
                      className={`py-2 px-3 text-xs font-bold rounded-lg border transition-all text-center ${
                        formData.semester_type === type
                          ? 'border-blue-600 bg-blue-50 text-blue-700 ring-1 ring-blue-500'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {type} Term
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Academic Year" hint="e.g. 2026–27 or 2026-2027">
                  {(id) => (
                    <Input
                      id={id}
                      value={formData.academic_year}
                      onChange={(e) => handleFieldChange('academic_year', e.target.value)}
                      placeholder="2026–27"
                      className="font-mono font-medium"
                    />
                  )}
                </Field>

                <Field label="Semester Number / Level" hint="Optional, e.g. Sem V or 5">
                  {(id) => (
                    <Input
                      id={id}
                      value={formData.semester_number}
                      onChange={(e) => handleFieldChange('semester_number', e.target.value)}
                      placeholder="e.g. Sem V"
                    />
                  )}
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Session Start Date" hint="Term commencement date">
                  {(id) => (
                    <Input
                      id={id}
                      type="date"
                      value={formData.session_start_date}
                      onChange={(e) => handleFieldChange('session_start_date', e.target.value)}
                    />
                  )}
                </Field>

                <Field label="Session End Date" hint="Term conclusion date">
                  {(id) => (
                    <Input
                      id={id}
                      type="date"
                      value={formData.session_end_date}
                      onChange={(e) => handleFieldChange('session_end_date', e.target.value)}
                    />
                  )}
                </Field>
              </div>
            </div>
          </Card>

          {/* Card 4: Statutory Attendance Threshold & Governance Policies */}
          <Card className="p-6 border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                <Shield className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Statutory Attendance & Compliance Policies</h3>
                <p className="text-xs text-slate-500">Institutional threshold for deficiency flagging and faculty self-correction window</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field
                label="Statutory Minimum Attendance Threshold (%)"
                hint="Students strictly below this cutoff are flagged as DEFICIENT institution-wide (0.00% to 100.00%)"
                required
              >
                {(id) => (
                  <div className="relative">
                    <Input
                      id={id}
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      value={formData.statutory_attendance_threshold}
                      onChange={(e) => handleFieldChange('statutory_attendance_threshold', parseFloat(e.target.value) || 0)}
                      className="font-bold text-slate-900 pr-10"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">%</span>
                  </div>
                )}
              </Field>

              <Field
                label="Faculty Self-Correction Window (Hours)"
                hint="Grace period during which faculty may modify attendance without HOD approval"
              >
                {(id) => (
                  <div className="relative">
                    <Input
                      id={id}
                      type="number"
                      step="1"
                      min="1"
                      max="168"
                      value={formData.faculty_correction_window_hours}
                      onChange={(e) => handleFieldChange('faculty_correction_window_hours', parseInt(e.target.value, 10) || 24)}
                      className="font-semibold text-slate-900 pr-14"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 font-medium text-xs">hours</span>
                  </div>
                )}
              </Field>
            </div>

            {/* Default Attendance Policy Selector */}
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <label className="text-sm font-bold text-slate-900 block">
                Default Attendance Policy for New Sessions (RULE-ATT-001)
              </label>
              <p className="text-xs text-slate-500">
                Governs how student attendance is initially populated when faculty initialize or open a new lecture session. Changes only apply to future session initializations.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                {/* Option 1: Present by Default */}
                <label
                  className={cn(
                    'flex flex-col p-3.5 rounded-xl border-2 cursor-pointer transition-all',
                    formData.default_attendance_status === 'PRESENT'
                      ? 'border-emerald-600 bg-emerald-50/60 ring-2 ring-emerald-600/20 shadow-xs'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  )}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                      Present by Default
                    </span>
                    <input
                      type="radio"
                      name="default_attendance_status"
                      value="PRESENT"
                      checked={formData.default_attendance_status === 'PRESENT'}
                      onChange={() => handleFieldChange('default_attendance_status', 'PRESENT')}
                      className="text-emerald-600 focus:ring-emerald-500 h-4 w-4"
                    />
                  </div>
                  <span className="text-xs text-slate-600 leading-relaxed">
                    <strong>Recommended.</strong> All enrolled students start marked <span className="text-emerald-700 font-semibold">Present</span>. Faculty only toggle the students who are absent.
                  </span>
                </label>

                {/* Option 2: Unmarked by Default */}
                <label
                  className={cn(
                    'flex flex-col p-3.5 rounded-xl border-2 cursor-pointer transition-all',
                    formData.default_attendance_status === 'UNMARKED'
                      ? 'border-amber-600 bg-amber-50/60 ring-2 ring-amber-600/20 shadow-xs'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  )}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-600" />
                      Unmarked by Default
                    </span>
                    <input
                      type="radio"
                      name="default_attendance_status"
                      value="UNMARKED"
                      checked={formData.default_attendance_status === 'UNMARKED'}
                      onChange={() => handleFieldChange('default_attendance_status', 'UNMARKED')}
                      className="text-amber-600 focus:ring-amber-500 h-4 w-4"
                    />
                  </div>
                  <span className="text-xs text-slate-600 leading-relaxed">
                    Explicit entry workflow. All students start unrecorded; faculty must mark each student Present or Absent before final submission.
                  </span>
                </label>

                {/* Option 3: Absent by Default */}
                <label
                  className={cn(
                    'flex flex-col p-3.5 rounded-xl border-2 cursor-pointer transition-all',
                    formData.default_attendance_status === 'ABSENT'
                      ? 'border-rose-600 bg-rose-50/60 ring-2 ring-rose-600/20 shadow-xs'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  )}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
                      Absent by Default
                    </span>
                    <input
                      type="radio"
                      name="default_attendance_status"
                      value="ABSENT"
                      checked={formData.default_attendance_status === 'ABSENT'}
                      onChange={() => handleFieldChange('default_attendance_status', 'ABSENT')}
                      className="text-rose-600 focus:ring-rose-500 h-4 w-4"
                    />
                  </div>
                  <span className="text-xs text-slate-600 leading-relaxed">
                    Attendee-marking workflow. All students start marked <span className="text-rose-700 font-semibold">Absent</span>. Ideal for optional events or seminar tracking.
                  </span>
                </label>
              </div>
            </div>
          </Card>

          {/* Form Actions Footer */}
          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={handleReset}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Revert Unsaved Edits
            </button>

            <Button
              type="button"
              onClick={handleSaveSettings}
              disabled={saving}
              variant="navy"
              size="md"
              className="shadow-xs gap-2"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save & Apply Settings
            </Button>
          </div>
        </div>

        {/* Right Side: Live Staff Login Screen Branding Preview (5 Cols) */}
        <div className="lg:col-span-5 sticky top-6 space-y-4">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 uppercase tracking-wider">
              <Eye className="h-4 w-4 text-blue-600" />
              Live Staff Login Page Preview
            </div>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
              Updates in Real-Time
            </span>
          </div>

          {/* Mock Top Application Header Bar Preview */}
          <div className="w-full bg-white rounded-xl border border-slate-200 shadow-xs p-3 flex items-center justify-between gap-2 overflow-hidden">
            <div className="flex items-center gap-2.5 min-w-0">
              <Logo size={30} light={false} src={localLogoPreview} shortName={formData.short_name || 'GCOE'} />
              <div className="min-w-0 flex flex-col">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-900 truncate">
                    {formData.app_display_name || (formData.short_name ? `${formData.short_name} AMS` : 'GCOEK AMS')}
                  </span>
                  <span className="px-1 py-0.2 rounded bg-slate-100 text-slate-600 text-[9px] uppercase font-bold border border-slate-200 shrink-0">
                    {formData.status_badge || 'AUTONOMOUS'}
                  </span>
                </div>
                <span className="text-[10px] text-slate-400 font-medium truncate max-w-[190px]">
                  {formData.name || 'Government College of Engineering, Kolhapur'}
                </span>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-slate-50 text-slate-600 text-[10px] border border-slate-200 font-semibold shrink-0">
              Threshold: {Number(formData.statutory_attendance_threshold || 75).toFixed(1)}%
            </span>
          </div>

          {/* Realistic Mock Login Screen Frame */}
          <div className="rounded-2xl border border-slate-200/90 bg-slate-50 p-6 shadow-sm flex flex-col items-center">
            <div className="w-full bg-white rounded-2xl shadow-[0_4px_24px_rgba(0,0,0,0.06)] border border-slate-200/90 p-6 sm:p-7">
              {/* Institutional Identification Header (Exact replica of Login.tsx) */}
              <div className="flex items-center gap-3.5 pb-5 mb-5 border-b border-slate-100">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-navy text-white shadow-xs">
                  <Logo
                    size={42}
                    light
                    src={localLogoPreview}
                    shortName={formData.short_name || 'GCOE'}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <h1 className="text-[14px] sm:text-[15px] font-bold tracking-tight text-slate-900 leading-snug line-clamp-2">
                    {formData.name || 'Government College of Engineering, Kolhapur'}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                    <span className="text-[11px] font-medium text-slate-500 truncate max-w-[180px]">
                      {formData.active_department || 'Computer Science & Engineering'}
                    </span>
                    <span className="text-slate-300 hidden sm:inline">•</span>
                    <span className="text-[10px] font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200/60 tabular-nums">
                      {previewTermLabel}
                    </span>
                  </div>
                </div>
              </div>

              {/* Mock Form Content Preview */}
              <div className="space-y-3 opacity-75 pointer-events-none select-none">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Staff Sign In</h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">Select your preferred authentication path.</p>
                </div>

                <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg text-[10px] font-bold">
                  <div className="text-center py-1.5 bg-white text-navy rounded shadow-xs">Email OTP</div>
                  <div className="text-center py-1.5 text-slate-500">Authenticator</div>
                </div>

                <div className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-3 flex items-center text-xs text-slate-400 font-mono">
                  faculty@{formData.short_name.toLowerCase() || 'college'}.edu
                </div>

                <div className="h-9 rounded-lg bg-navy text-white text-xs font-semibold flex items-center justify-center">
                  Send email code
                </div>
              </div>
            </div>

            {/* Mock Institutional Footer */}
            <footer className="mt-4 text-center text-[10px] text-slate-400 leading-normal max-w-sm px-2">
              <p className="line-clamp-2">{previewFooter}</p>
            </footer>
          </div>

          <Card className="p-4 border-slate-200 bg-white/70 text-xs text-slate-500 space-y-2">
            <div className="flex items-center gap-1.5 font-bold text-slate-800">
              <Shield className="h-3.5 w-3.5 text-blue-600" />
              Administrator Authority Note
            </div>
            <p className="leading-relaxed">
              Updates to these fields execute atomic backend transactions, log immutable compliance audit entries, and are immediately returned via the public endpoint for new sessions without rebuilding the frontend application.
            </p>
          </Card>
        </div>
      </div>

      {/* Confirmation Modal: Changing Default Attendance Policy */}
      {policyConfirmModalOpen && (
        <Dialog
          open={policyConfirmModalOpen}
          onClose={() => setPolicyConfirmModalOpen(false)}
          title="Confirm Default Attendance Policy Change"
          footer={
            <div className="flex gap-2 justify-end">
              <Button variant="ghost" onClick={() => setPolicyConfirmModalOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => handleSaveSettings(undefined, true)}
                disabled={saving}
                className="bg-navy text-white hover:bg-navy-light"
              >
                {saving ? 'Applying…' : 'Confirm Policy Change'}
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <p className="text-sm text-slate-700 leading-normal">
              You are updating the institutional default attendance policy to{' '}
              <strong className="text-navy font-bold">
                {formData.default_attendance_status === 'PRESENT'
                  ? 'Present by Default (Mark Absentees)'
                  : formData.default_attendance_status === 'UNMARKED'
                  ? 'Unmarked by Default (Explicit Entry)'
                  : 'Absent by Default (Mark Attendees)'}
              </strong>.
            </p>
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 text-xs text-blue-900 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <Info className="h-4 w-4 text-blue-700 shrink-0" />
                Scope of Policy Modification
              </p>
              <p className="text-blue-800 leading-relaxed">
                This change governs future attendance session initialization. Existing sessions, saved drafts, submitted marks, and historical ledger calculations will remain strictly unchanged.
              </p>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
