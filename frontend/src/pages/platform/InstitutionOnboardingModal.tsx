import React, { useState } from 'react';
import { institutionsApi, type Institution } from '../../lib/api';

interface OnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (institution: Institution) => void;
}

export const InstitutionOnboardingModal: React.FC<OnboardingModalProps> = ({ isOpen, onClose, onSuccess }) => {
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Form State across 8 Steps
  const [formData, setFormData] = useState({
    // Step 1: Identity
    name: '',
    code: '',
    slug: '',
    // Step 2: Contact
    contact_email: '',
    contact_phone: '',
    address: '',
    website: '',
    // Step 3: Dynamic Branding
    brand_color: '#1E3A8A',
    logo_url: '',
    // Step 4: Governance & Policies
    statutory_attendance_threshold: 75.0,
    faculty_correction_window_hours: 24,
    academic_calendar_type: 'SEMESTER',
    // Step 5: Administrator Account
    admin_full_name: '',
    admin_email: '',
    admin_password: '',
    // Step 6: Academic Calendar & Term
    academic_year_name: '2026-2027',
    academic_year_start: '2026-06-15',
    academic_year_end: '2027-05-31',
    // Step 7: Core Departments
    departments: [
      { name: 'Computer Science & Engineering', code: 'CSE', description: 'Core Computing Sciences' },
      { name: 'Mechanical Engineering', code: 'MECH', description: 'Thermal & Manufacturing' },
    ],
  });

  if (!isOpen) return null;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => {
      const next = { ...prev, [name]: value };
      if (name === 'name' && !prev.slug) {
        next.slug = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      }
      return next;
    });
  };

  const handleDeptChange = (index: number, field: string, val: string) => {
    setFormData((prev) => {
      const updated = [...prev.departments];
      updated[index] = { ...updated[index], [field]: val };
      return { ...prev, departments: updated };
    });
  };

  const addDepartment = () => {
    setFormData((prev) => ({
      ...prev,
      departments: [...prev.departments, { name: '', code: '', description: '' }],
    }));
  };

  const removeDepartment = (index: number) => {
    if (formData.departments.length <= 1) return;
    setFormData((prev) => ({
      ...prev,
      departments: prev.departments.filter((_, i) => i !== index),
    }));
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await institutionsApi.onboardInstitution({
        name: formData.name.trim(),
        code: formData.code.trim().toUpperCase(),
        slug: formData.slug.trim().toLowerCase(),
        contact_email: formData.contact_email.trim(),
        contact_phone: formData.contact_phone.trim(),
        address: formData.address.trim(),
        website: formData.website.trim(),
        brand_color: formData.brand_color,
        logo_url: formData.logo_url.trim(),
        statutory_attendance_threshold: Number(formData.statutory_attendance_threshold),
        faculty_correction_window_hours: Number(formData.faculty_correction_window_hours),
        admin_full_name: formData.admin_full_name.trim(),
        admin_email: formData.admin_email.trim(),
        admin_password: formData.admin_password.trim() || undefined,
        departments: formData.departments.filter((d) => d.name && d.code),
        academic_year_name: formData.academic_year_name.trim(),
      });

      if (res.ok && res.data) {
        onSuccess(res.data.institution);
        onClose();
      } else {
        setError(res.error?.message || 'Onboarding failed. Please check inputs.');
      }
    } catch (err: any) {
      setError(err?.message || 'Network error executing onboarding.');
    } finally {
      setSubmitting(false);
    }
  };

  const steps = [
    'Identity',
    'Contact',
    'Branding',
    'Policies',
    'Administrator',
    'Academic Year',
    'Departments',
    'Review & Finalize',
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="bg-slate-900 text-white px-6 py-5 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold tracking-wider uppercase text-blue-400">Platform Administration</span>
            <h2 className="text-xl font-bold">Onboard New Educational Institution</h2>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white rounded-lg p-1.5 transition"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {/* Stepper Bar */}
        <div className="bg-slate-50 border-b border-slate-200 px-6 py-3">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            {steps.map((label, idx) => (
              <button
                key={label}
                type="button"
                onClick={() => setCurrentStep(idx + 1)}
                className={`flex items-center gap-1.5 transition ${
                  currentStep === idx + 1
                    ? 'text-blue-600 font-bold'
                    : currentStep > idx + 1
                    ? 'text-emerald-600'
                    : 'text-slate-400'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${
                    currentStep === idx + 1
                      ? 'bg-blue-600 text-white'
                      : currentStep > idx + 1
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {currentStep > idx + 1 ? '✓' : idx + 1}
                </span>
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 max-h-[60vh] overflow-y-auto">
          {error && (
            <div className="mb-5 p-3.5 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl flex items-start gap-2">
              <span className="text-red-500 font-bold">⚠️</span>
              <div>{error}</div>
            </div>
          )}

          {/* STEP 1: Institution Identity */}
          {currentStep === 1 && (
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-800">Step 1: Institutional Identity & Codes</h3>
              <p className="text-sm text-slate-500">Define authoritative institutional name and scoped short code.</p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Official College Name *</label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  placeholder="e.g. Shivaji Institute of Technology"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                  required
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Acronym / Code *</label>
                  <input
                    type="text"
                    name="code"
                    value={formData.code}
                    onChange={handleChange}
                    placeholder="e.g. SIT"
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm uppercase"
                    required
                  />
                  <span className="text-[11px] text-slate-400">Unique institutional code across the platform</span>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">URL Identifier (Slug) *</label>
                  <input
                    type="text"
                    name="slug"
                    value={formData.slug}
                    onChange={handleChange}
                    placeholder="e.g. sit"
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm lowercase"
                    required
                  />
                  <span className="text-[11px] text-slate-400">Used for tenant subdomain routing</span>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Contact Details */}
          {currentStep === 2 && (
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-800">Step 2: Official Institutional Contact</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Official Email</label>
                  <input
                    type="email"
                    name="contact_email"
                    value={formData.contact_email}
                    onChange={handleChange}
                    placeholder="e.g. info@sit.edu.test"
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Contact Phone</label>
                  <input
                    type="text"
                    name="contact_phone"
                    value={formData.contact_phone}
                    onChange={handleChange}
                    placeholder="+91 231 2999000"
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Campus Address</label>
                <textarea
                  name="address"
                  value={formData.address}
                  onChange={handleChange}
                  rows={2}
                  placeholder="Campus location, City, State, PIN"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Official Website</label>
                <input
                  type="url"
                  name="website"
                  value={formData.website}
                  onChange={handleChange}
                  placeholder="https://www.sit.edu.test"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                />
              </div>
            </div>
          )}

          {/* STEP 3: Dynamic Branding */}
          {currentStep === 3 && (
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-800">Step 3: Dynamic Visual Branding</h3>
              <p className="text-sm text-slate-500">Customize the college's visual aesthetic across dashboard headers and reports.</p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Primary Brand Accent Color</label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    name="brand_color"
                    value={formData.brand_color}
                    onChange={handleChange}
                    className="w-12 h-12 rounded-xl border border-slate-200 cursor-pointer p-0.5"
                  />
                  <input
                    type="text"
                    name="brand_color"
                    value={formData.brand_color}
                    onChange={handleChange}
                    className="w-36 px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm font-mono"
                  />
                  <div
                    className="px-4 py-2 rounded-xl text-white text-xs font-bold shadow-sm"
                    style={{ backgroundColor: formData.brand_color }}
                  >
                    Preview Badge
                  </div>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Logo / Crest URL</label>
                <input
                  type="text"
                  name="logo_url"
                  value={formData.logo_url}
                  onChange={handleChange}
                  placeholder="/brand/sit-logo.svg or https://..."
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                />
              </div>
            </div>
          )}

          {/* STEP 4: Governance & Statutory Policies */}
          {currentStep === 4 && (
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-800">Step 4: Statutory Attendance & Governance Policies</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Statutory Attendance Threshold (%) *
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="50"
                    max="100"
                    name="statutory_attendance_threshold"
                    value={formData.statutory_attendance_threshold}
                    onChange={handleChange}
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                    required
                  />
                  <span className="text-[11px] text-slate-400">Deficiency flag strictly triggered below this % (RULE-ATT-001)</span>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Faculty Self-Correction Window (Hours) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="168"
                    name="faculty_correction_window_hours"
                    value={formData.faculty_correction_window_hours}
                    onChange={handleChange}
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                    required
                  />
                  <span className="text-[11px] text-slate-400">Window before requiring HOD review (RULE-CORR-001)</span>
                </div>
              </div>
            </div>
          )}

          {/* STEP 5: Initial Administrator Account */}
          {currentStep === 5 && (
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-800">Step 5: Initial College Administrator</h3>
              <p className="text-sm text-slate-500">Provision the primary institutional admin who will govern this college.</p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Administrator Full Name *</label>
                <input
                  type="text"
                  name="admin_full_name"
                  value={formData.admin_full_name}
                  onChange={handleChange}
                  placeholder="e.g. Prof. Administrator"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                  required
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Administrator Email *</label>
                  <input
                    type="email"
                    name="admin_email"
                    value={formData.admin_email}
                    onChange={handleChange}
                    placeholder="admin@sit.edu.test"
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Initial Password</label>
                  <input
                    type="password"
                    name="admin_password"
                    value={formData.admin_password}
                    onChange={handleChange}
                    placeholder="Defaults to Demo@AMS2026!"
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 6: Academic Calendar */}
          {currentStep === 6 && (
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-800">Step 6: Academic Calendar & Term</h3>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Initial Academic Year Name *</label>
                <input
                  type="text"
                  name="academic_year_name"
                  value={formData.academic_year_name}
                  onChange={handleChange}
                  placeholder="e.g. 2026-2027"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                  required
                />
              </div>
            </div>
          )}

          {/* STEP 7: Departments */}
          {currentStep === 7 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-semibold text-slate-800">Step 7: Initial Academic Departments</h3>
                  <p className="text-sm text-slate-500">Seed initial faculties (department codes can safely duplicate other colleges).</p>
                </div>
                <button
                  type="button"
                  onClick={addDepartment}
                  className="px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg text-xs font-bold transition"
                >
                  + Add Department
                </button>
              </div>

              <div className="space-y-3">
                {formData.departments.map((dept, idx) => (
                  <div key={idx} className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-3">
                    <div className="flex-1">
                      <input
                        type="text"
                        placeholder="Department Name (e.g. Computer Science)"
                        value={dept.name}
                        onChange={(e) => handleDeptChange(idx, 'name', e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-blue-500 outline-none"
                      />
                    </div>
                    <div className="w-24">
                      <input
                        type="text"
                        placeholder="Code"
                        value={dept.code}
                        onChange={(e) => handleDeptChange(idx, 'code', e.target.value.toUpperCase())}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs uppercase font-bold focus:ring-2 focus:ring-blue-500 outline-none"
                      />
                    </div>
                    {formData.departments.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeDepartment(idx)}
                        className="text-red-500 hover:text-red-700 p-1 text-sm"
                        title="Remove"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STEP 8: Review & Finalize */}
          {currentStep === 8 && (
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-800">Step 8: Final Review & Confirmation</h3>
              <p className="text-sm text-slate-500">Verify configuration before transactionally provisioning the institution.</p>
              
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 text-sm">
                <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                  <span className="font-semibold text-slate-700">College:</span>
                  <span className="font-bold text-slate-900">{formData.name} ({formData.code})</span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                  <span className="font-semibold text-slate-700">Branding Accent:</span>
                  <div className="flex items-center gap-2">
                    <span className="w-4 h-4 rounded-full" style={{ backgroundColor: formData.brand_color }} />
                    <span className="font-mono text-xs">{formData.brand_color}</span>
                  </div>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                  <span className="font-semibold text-slate-700">Statutory Threshold:</span>
                  <span className="font-bold text-blue-700">{formData.statutory_attendance_threshold}%</span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                  <span className="font-semibold text-slate-700">Lead Administrator:</span>
                  <span className="text-slate-800">{formData.admin_full_name} ({formData.admin_email})</span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                  <span className="font-semibold text-slate-700">Academic Year:</span>
                  <span className="text-slate-800">{formData.academic_year_name}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="font-semibold text-slate-700">Departments:</span>
                  <span className="text-slate-800">{formData.departments.map((d) => d.code).join(', ')}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="bg-slate-50 px-6 py-4 border-t border-slate-200 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setCurrentStep((p) => Math.max(1, p - 1))}
            disabled={currentStep === 1 || submitting}
            className="px-4 py-2 border border-slate-300 rounded-xl text-sm font-semibold text-slate-700 hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            ← Previous
          </button>
          
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-sm font-semibold text-slate-500 hover:text-slate-800 transition"
            >
              Cancel
            </button>
            {currentStep < 8 ? (
              <button
                type="button"
                onClick={() => setCurrentStep((p) => Math.min(8, p + 1))}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-semibold shadow-sm transition"
              >
                Next →
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting || !formData.name || !formData.code || !formData.admin_email}
                className="px-6 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold shadow-md disabled:opacity-50 transition flex items-center gap-2"
              >
                {submitting ? 'Provisioning...' : '✓ Complete Onboarding'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
