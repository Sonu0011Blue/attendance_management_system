import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  ArrowLeft, Download, FileText, Mail, Phone, AlertTriangle, CheckCircle,
  Clock, Calendar, BookOpen, User, ShieldAlert, History, Filter, ChevronLeft,
  ChevronRight, Send, HelpCircle, ExternalLink, Activity
} from 'lucide-react';
import { studentsApi, escalationsApi, type StudentProfileData, type StudentTimelineResponse } from '../../../lib/api';
import { useDocumentTitle } from '../../../lib/useDocumentTitle';
import { Button, Banner, Dialog } from '../../../components/ui';
import { cn } from '../../../lib/format';
import { useContextualBack } from '../../../lib/navigation';

export default function StudentProfile() {
  const { id } = useParams<{ id: string }>();
  const { goBack, fromTitle } = useContextualBack('/office/students');

  const [activeTab, setActiveTab] = useState<'overview' | 'timeline' | 'subjects' | 'history' | 'guardians'>('overview');
  const [guardians, setGuardians] = useState<any[]>([]);
  const [guardianForm, setGuardianForm] = useState({ relationship: 'FATHER', full_name: '', email: '', phone: '', is_primary: true });
  const [guardianMsg, setGuardianMsg] = useState<string | null>(null);
  const [profile, setProfile] = useState<StudentProfileData | null>(null);
  const [timeline, setTimeline] = useState<StudentTimelineResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Timeline filters
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [timelinePage, setTimelinePage] = useState<number>(1);

  // Dialog states
  const [contactOpen, setContactOpen] = useState(false);
  const [concernOpen, setConcernOpen] = useState(false);
  const [concernCategory, setConcernCategory] = useState('ATTENDANCE_DEFICIT');
  const [concernSeverity, setConcernSeverity] = useState('HIGH');
  const [concernSubject, setConcernSubject] = useState('');
  const [concernDescription, setConcernDescription] = useState('');
  const [concernSubmitting, setConcernSubmitting] = useState(false);
  const [concernSuccess, setConcernSuccess] = useState<string | null>(null);

  useDocumentTitle(profile ? `${profile.student.full_name} (${profile.student.roll_number}) — Academic Profile` : 'Student Academic Profile');

  const fetchProfile = async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await studentsApi.getStudentProfile(id);
      if (res.ok && res.data) {
        setProfile(res.data);
      } else {
        setError(res.error?.message || 'Failed to load student profile.');
      }
    } catch (e: any) {
      setError(e.message || 'An unexpected error occurred while loading student profile.');
    } finally {
      setLoading(false);
    }
  };

  const fetchTimeline = async (page: number = 1) => {
    if (!id) return;
    setTimelineLoading(true);
    try {
      const params: Record<string, string | number> = {
        page,
        page_size: 20,
      };
      if (selectedSubject) params.subject_id = selectedSubject;
      if (selectedStatus && selectedStatus !== 'ALL') params.status = selectedStatus;
      if (selectedType && selectedType !== 'ALL') params.session_type = selectedType;
      if (startDate) params.start_date = startDate;
      if (endDate) params.end_date = endDate;

      const res = await studentsApi.getStudentTimeline(id, params);
      if (res.ok && res.data) {
        setTimeline(res.data);
        setTimelinePage(page);
      }
    } catch (e) {
      // Non-critical, ledger can fail gracefully
    } finally {
      setTimelineLoading(false);
    }
  };

  useEffect(() => {
    fetchProfile();
    if (id) {
      studentsApi.getGuardianContacts(Number(id)).then((res) => {
        const list = Array.isArray(res.data) ? res.data : res.data?.results;
        if (res.ok && list) setGuardians(list);
      }).catch(() => {});
    }
  }, [id]);

  useEffect(() => {
    if (activeTab === 'timeline') {
      fetchTimeline(1);
    }
  }, [activeTab, selectedSubject, selectedStatus, selectedType, startDate, endDate]);

  const handleExport = (format: 'pdf' | 'csv') => {
    if (!id) return;
    const url = studentsApi.getExportUrl(id, format);
    window.open(url, '_blank');
  };

  const handleRaiseConcern = async () => {
    if (!profile || !concernDescription.trim()) return;
    setConcernSubmitting(true);
    setConcernSuccess(null);
    try {
      const payload: any = {
        student_id: profile.student.id,
        concern_category: concernCategory,
        severity: concernSeverity,
        title: `Academic Concern: ${profile.student.full_name} (${profile.student.roll_number}) - ${concernCategory.replace('_', ' ')}`,
        description: concernDescription.trim(),
      };
      if (concernSubject) {
        payload.subject_id = Number(concernSubject);
      }
      const res = await escalationsApi.createCase(payload);
      if (res.ok) {
        setConcernSuccess('Academic concern successfully submitted to departmental leadership.');
        setTimeout(() => {
          setConcernOpen(false);
          setConcernSuccess(null);
          setConcernDescription('');
        }, 1500);
      } else {
        setError(res.error?.message || 'Failed to submit academic concern.');
      }
    } catch (e: any) {
      setError(e.message || 'Error submitting escalation case.');
    } finally {
      setConcernSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
          <span className="text-sm font-medium text-slate-500">Retrieving student academic timeline & authoritative records...</span>
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12">
        <Banner tone="red">
          {error || 'Student record could not be loaded.'}
        </Banner>
        <div className="mt-4">
          <Button variant="secondary" onClick={() => goBack()}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Directory
          </Button>
        </div>
      </div>
    );
  }

  const { student, overall_metrics, subject_breakdown, weekly_trends, enrollment_history, corrections_summary, audit_events } = profile;

  // Status badge styling
  const isDefaulter = overall_metrics.risk_category === 'DEFAULTER';
  const isWarning = overall_metrics.risk_category === 'WARNING';
  const isCompliant = overall_metrics.risk_category === 'COMPLIANT';

  const riskBadgeColor = isDefaulter
    ? 'bg-rose-50 text-rose-700 border-rose-200'
    : isWarning
    ? 'bg-amber-50 text-amber-700 border-amber-200'
    : isCompliant
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : 'bg-slate-50 text-slate-700 border-slate-200';

  const riskText = isDefaulter
    ? 'Statutory Defaulter (< 75%)'
    : isWarning
    ? 'At-Risk Warning (75% - 79.99%)'
    : isCompliant
    ? 'Statutory Compliant (≥ 80%)'
    : 'Newly Enrolled (Neutral)';

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Top Header & Navigation */}
      <div className="flex flex-col gap-4 pb-4 border-b border-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-4">
            <Button
              variant="secondary"
              onClick={() => goBack()}
              title={`Back to ${fromTitle}`}
              className="h-10 w-10 p-0 flex items-center justify-center shrink-0 mt-0.5"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{student.full_name}</h1>
                <span className="font-mono text-xs px-2.5 py-0.5 rounded-md bg-blue-50 text-blue-700 font-bold border border-blue-200">
                  Roll: {student.roll_number}
                </span>
                <span className="font-mono text-xs px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold border border-slate-200">
                  PRN: {student.prn}
                </span>
                <span className={cn("inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-xs font-bold border", riskBadgeColor)}>
                  {isDefaulter && <AlertTriangle className="h-3 w-3" />}
                  {isWarning && <Clock className="h-3 w-3" />}
                  {isCompliant && <CheckCircle className="h-3 w-3" />}
                  {riskText}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {student.department_name} • {student.program_name} • Semester {student.semester_number} ({student.academic_year_name}) • {student.division_name} {student.batch ? `(Batch ${student.batch})` : ''}
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            <Button
              variant="secondary"
              onClick={() => setContactOpen(true)}
              className="flex items-center gap-1.5 text-xs font-semibold"
            >
              <Phone className="h-3.5 w-3.5" />
              Contact
            </Button>
            <Button
              variant="secondary"
              onClick={() => setConcernOpen(true)}
              className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 border-amber-200 hover:bg-amber-50"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Raise Concern
            </Button>
            <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              <button
                onClick={() => handleExport('pdf')}
                title="Download Official PDF Dossier"
                className="px-2.5 py-1.5 text-xs font-semibold rounded-md bg-white text-slate-700 shadow-xs hover:text-blue-700 flex items-center gap-1.5"
              >
                <Download className="h-3.5 w-3.5" />
                PDF
              </button>
              <button
                onClick={() => handleExport('csv')}
                title="Export CSV Attendance Ledger"
                className="px-2.5 py-1.5 text-xs font-semibold rounded-md text-slate-600 hover:bg-white hover:text-slate-800 flex items-center gap-1.5"
              >
                <FileText className="h-3.5 w-3.5" />
                CSV
              </button>
            </div>
          </div>
        </div>

        {/* Action Guidance Banner for At-Risk Students */}
        {isDefaulter && (
          <div className="bg-rose-50/80 border border-rose-200 rounded-xl p-3 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-xs text-rose-900 flex-1">
              <span className="font-bold">Statutory Attendance Shortage: </span>
              Current attendance is {overall_metrics.overall_percentage}% (below mandatory {overall_metrics.statutory_threshold}% statutory threshold).
              Student must attend the next <span className="font-bold underline">{overall_metrics.consecutive_needed_for_75} consecutive lectures</span> across scheduled subjects to restore minimum compliance.
            </div>
          </div>
        )}

        {isWarning && (
          <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-3 flex items-start gap-3">
            <Clock className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 flex-1">
              <span className="font-bold">Early Warning Threshold: </span>
              Current attendance is {overall_metrics.overall_percentage}% (nearing 75% cutoff).
              Student has a safety margin of <span className="font-bold">{overall_metrics.buffer_can_miss} missed lecture(s)</span> before falling into statutory defaulter classification.
            </div>
          </div>
        )}
      </div>

      {/* KPI Stat Cards (Authoritative Metrics) */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
        {/* Overall Attendance */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs col-span-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Overall Attendance</span>
            <span className={cn("text-xs font-bold px-2 py-0.5 rounded-full border", riskBadgeColor)}>
              {overall_metrics.risk_category}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-slate-900 font-mono">
              {overall_metrics.overall_percentage}%
            </span>
            <span className="text-xs text-slate-500">
              ({overall_metrics.total_attended} / {overall_metrics.total_conducted} marked)
            </span>
          </div>
          {/* Progress bar */}
          <div className="mt-3 relative h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
            <div
              className={cn(
                "h-full rounded-full transition-all duration-500",
                isDefaulter ? "bg-rose-500" : isWarning ? "bg-amber-500" : "bg-emerald-500"
              )}
              style={{ width: `${Math.min(100, overall_metrics.overall_percentage)}%` }}
            />
            {/* 75% Statutory Marker */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-slate-900"
              style={{ left: '75%' }}
              title="75% Statutory Cutoff"
            />
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-slate-400 font-medium">
            <span>0%</span>
            <span className="text-slate-700 font-bold">75% Statutory Minimum</span>
            <span>100%</span>
          </div>
        </div>

        {/* Theory Attendance */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Theory Lectures</span>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-extrabold text-slate-900 font-mono">{overall_metrics.theory_percentage}%</span>
          </div>
          <p className="text-xs text-slate-500 mt-1 font-mono">
            {overall_metrics.theory_attended} of {overall_metrics.theory_conducted} attended
          </p>
        </div>

        {/* Lab Attendance */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Lab Practicals</span>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-extrabold text-slate-900 font-mono">{overall_metrics.lab_percentage}%</span>
          </div>
          <p className="text-xs text-slate-500 mt-1 font-mono">
            {overall_metrics.lab_attended} of {overall_metrics.lab_conducted} attended
          </p>
        </div>

        {/* Absences */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Marked Absences</span>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-extrabold text-rose-600 font-mono">{overall_metrics.total_absent}</span>
            <span className="text-xs text-slate-400">sessions</span>
          </div>
          <p className="text-xs text-slate-500 mt-1">Conducted absence records</p>
        </div>

        {/* Unmarked Sessions (Invariant: Never counted as absent) */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Unmarked</span>
            <span title="Unmarked lectures are pending faculty submission and are not counted as student absences" className="text-slate-400 cursor-help">
              <HelpCircle className="h-3 w-3" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-extrabold text-slate-700 font-mono">{overall_metrics.total_unmarked}</span>
            <span className="text-xs text-slate-400">pending</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1 font-medium text-emerald-700">
            Never treated as absences
          </p>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="border-b border-slate-200 bg-white rounded-t-xl px-4 pt-2 flex items-center gap-2 overflow-x-auto">
        <button
          onClick={() => setActiveTab('overview')}
          className={cn(
            "px-4 py-2.5 text-xs font-bold border-b-2 flex items-center gap-2 whitespace-nowrap transition-colors",
            activeTab === 'overview'
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-slate-500 hover:text-slate-800"
          )}
        >
          <Activity className="h-4 w-4" />
          Overview & Academic Details
        </button>

        <button
          onClick={() => setActiveTab('timeline')}
          className={cn(
            "px-4 py-2.5 text-xs font-bold border-b-2 flex items-center gap-2 whitespace-nowrap transition-colors",
            activeTab === 'timeline'
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-slate-500 hover:text-slate-800"
          )}
        >
          <Calendar className="h-4 w-4" />
          Lecture Timeline Ledger ({overall_metrics.total_conducted})
        </button>

        <button
          onClick={() => setActiveTab('subjects')}
          className={cn(
            "px-4 py-2.5 text-xs font-bold border-b-2 flex items-center gap-2 whitespace-nowrap transition-colors",
            activeTab === 'subjects'
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-slate-500 hover:text-slate-800"
          )}
        >
          <BookOpen className="h-4 w-4" />
          Subject Analysis & Trends ({subject_breakdown.length})
        </button>

        <button
          onClick={() => setActiveTab('history')}
          className={cn(
            "px-4 py-2.5 text-xs font-bold border-b-2 flex items-center gap-2 whitespace-nowrap transition-colors",
            activeTab === 'history'
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-slate-500 hover:text-slate-800"
          )}
        >
          <History className="h-4 w-4" />
          Enrollment History & Audit
        </button>

        <button
          onClick={() => setActiveTab('guardians')}
          className={cn(
            "px-4 py-2.5 text-xs font-bold border-b-2 flex items-center gap-2 whitespace-nowrap transition-colors",
            activeTab === 'guardians'
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-slate-500 hover:text-slate-800"
          )}
        >
          <User className="h-4 w-4" />
          Guardians ({guardians.length})
        </button>
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Two-Column Grid: Profile info & Subject Quick Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Student Verified Profile Card */}
            <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-4">
              <h2 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-3 flex items-center gap-2">
                <User className="h-4 w-4 text-blue-600" />
                Verified Academic Profile
              </h2>

              <dl className="space-y-3 text-xs">
                <div className="flex justify-between py-1 border-b border-slate-50">
                  <dt className="text-slate-500">Full Name</dt>
                  <dd className="font-semibold text-slate-900">{student.full_name}</dd>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-50">
                  <dt className="text-slate-500">Roll Number</dt>
                  <dd className="font-mono font-bold text-slate-900">{student.roll_number}</dd>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-50">
                  <dt className="text-slate-500">University PRN</dt>
                  <dd className="font-mono font-bold text-blue-700">{student.full_prn || student.prn}</dd>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-50">
                  <dt className="text-slate-500">Department</dt>
                  <dd className="font-medium text-slate-900">{student.department_name}</dd>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-50">
                  <dt className="text-slate-500">Program / Degree</dt>
                  <dd className="font-medium text-slate-900">{student.program_name}</dd>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-50">
                  <dt className="text-slate-500">Semester & Year</dt>
                  <dd className="font-medium text-slate-900">Sem {student.semester_number} ({student.academic_year_name})</dd>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-50">
                  <dt className="text-slate-500">Division & Batch</dt>
                  <dd className="font-medium text-slate-900">{student.division_name} {student.batch ? `(Batch ${student.batch})` : ''}</dd>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-50">
                  <dt className="text-slate-500">Official Student Email</dt>
                  <dd className="font-mono text-slate-700">{student.official_email}</dd>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-50">
                  <dt className="text-slate-500">Parent / Guardian</dt>
                  <dd className="font-medium text-slate-900">{student.parent_name || '—'}</dd>
                </div>
                <div className="flex justify-between py-1">
                  <dt className="text-slate-500">Parent Emergency Contact</dt>
                  <dd className="font-mono text-slate-900">{student.parent_phone || '—'}</dd>
                </div>
              </dl>
            </div>

            {/* Quick Subject Breakdown Cards */}
            <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs lg:col-span-2 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-blue-600" />
                  Subject Attendance Summary (Current Semester)
                </h2>
                <Button variant="ghost" onClick={() => setActiveTab('subjects')} className="text-xs text-blue-600 hover:text-blue-800 p-0 h-auto font-semibold">
                  Detailed Analysis →
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {subject_breakdown.map((sub) => {
                  const subDefaulter = sub.risk_category === 'DEFAULTER';
                  const subWarning = sub.risk_category === 'WARNING';
                  return (
                    <div
                      key={sub.subject_id}
                      className={cn(
                        "p-3.5 rounded-xl border transition-all",
                        subDefaulter
                          ? "bg-rose-50/40 border-rose-200"
                          : subWarning
                          ? "bg-amber-50/40 border-amber-200"
                          : "bg-slate-50/60 border-slate-200"
                      )}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                            {sub.subject_code}
                          </span>
                          <h4 className="text-xs font-bold text-slate-900 mt-1 line-clamp-1">{sub.subject_name}</h4>
                          <p className="text-[11px] text-slate-500 mt-0.5">{sub.faculty_name}</p>
                        </div>
                        <div className="text-right">
                          <span className="text-base font-mono font-extrabold text-slate-900">{sub.attendance_percentage}%</span>
                          <div className="text-[10px] text-slate-500 font-mono">
                            {sub.attended}/{sub.total_conducted} attended
                          </div>
                        </div>
                      </div>

                      {/* Mini bar */}
                      <div className="mt-2.5 h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className={cn(
                            "h-full rounded-full",
                            subDefaulter ? "bg-rose-500" : subWarning ? "bg-amber-500" : "bg-emerald-500"
                          )}
                          style={{ width: `${Math.min(100, sub.attendance_percentage)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Weekly Trends Mini Chart */}
              {weekly_trends.length > 0 && (
                <div className="mt-4 pt-4 border-t border-slate-100">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">Weekly Attendance Progression</h3>
                  <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                    {weekly_trends.map((w, idx) => (
                      <div key={idx} className="bg-slate-50 p-2 rounded-lg border border-slate-200 text-center">
                        <span className="text-[10px] text-slate-500 font-medium block truncate">{w.week_label}</span>
                        <span className="text-xs font-bold font-mono text-slate-900 block mt-1">{w.percentage}%</span>
                        <div className="mt-1 h-1 w-full bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className={cn("h-full", w.percentage < 75 ? "bg-rose-500" : "bg-emerald-500")}
                            style={{ width: `${w.percentage}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LECTURE TIMELINE LEDGER */}
      {activeTab === 'timeline' && (
        <div className="space-y-4">
          {/* Timeline Filter Controls */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <Filter className="h-4 w-4 text-slate-400" />
              {/* Subject Filter */}
              <select
                value={selectedSubject}
                onChange={(e) => setSelectedSubject(e.target.value)}
                className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 outline-hidden focus:border-blue-500"
              >
                <option value="">All Subjects ({subject_breakdown.length})</option>
                {subject_breakdown.map((s) => (
                  <option key={s.subject_id} value={s.subject_id}>
                    {s.subject_code} — {s.subject_name}
                  </option>
                ))}
              </select>

              {/* Status Filter */}
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 outline-hidden focus:border-blue-500"
              >
                <option value="ALL">All Marks (Present, Absent, Unmarked)</option>
                <option value="PRESENT">Present Sessions Only</option>
                <option value="ABSENT">Absent Sessions Only</option>
                <option value="UNMARKED">Unmarked / Pending</option>
              </select>

              {/* Session Type */}
              <select
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
                className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 outline-hidden focus:border-blue-500"
              >
                <option value="ALL">Theory & Lab Sessions</option>
                <option value="THEORY">Theory Only</option>
                <option value="LAB">Lab / Practicals Only</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-mono text-slate-700 outline-hidden"
                placeholder="Start Date"
              />
              <span className="text-slate-400 text-xs">to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-mono text-slate-700 outline-hidden"
                placeholder="End Date"
              />
              {(selectedSubject || selectedStatus !== 'ALL' || selectedType !== 'ALL' || startDate || endDate) && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setSelectedSubject('');
                    setSelectedStatus('ALL');
                    setSelectedType('ALL');
                    setStartDate('');
                    setEndDate('');
                  }}
                  className="text-xs text-rose-600 hover:text-rose-800 h-8 px-2"
                >
                  Reset Filters
                </Button>
              )}
            </div>
          </div>

          {/* Timeline Table */}
          {timelineLoading ? (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center shadow-xs">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent mx-auto mb-3" />
              <span className="text-xs text-slate-500">Querying lecture timeline ledger...</span>
            </div>
          ) : !timeline || timeline.results.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center shadow-xs">
              <Calendar className="h-10 w-10 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-800">No Lecture Records Found</h3>
              <p className="text-xs text-slate-500 mt-1">Try adjusting the filter criteria or date range.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="px-6 py-3.5 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">
                  Showing {timeline.results.length} of {timeline.pagination.count} sessions
                </span>
                <div className="flex items-center gap-3 text-xs">
                  <span className="text-emerald-700 font-semibold flex items-center gap-1">
                    <CheckCircle className="h-3.5 w-3.5" /> {timeline.summary.present_count} Present
                  </span>
                  <span className="text-rose-700 font-semibold flex items-center gap-1">
                    <AlertTriangle className="h-3.5 w-3.5" /> {timeline.summary.absent_count} Absent
                  </span>
                  <span className="text-slate-600 font-semibold flex items-center gap-1">
                    <HelpCircle className="h-3.5 w-3.5" /> {timeline.summary.unmarked_count} Unmarked
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-6 py-3">Date & Time</th>
                      <th className="px-6 py-3">Subject</th>
                      <th className="px-6 py-3">Type & Batch</th>
                      <th className="px-6 py-3">Faculty & Room</th>
                      <th className="px-6 py-3 text-center">Session State</th>
                      <th className="px-6 py-3 text-center">Attendance Mark</th>
                      <th className="px-6 py-3 text-right">Corrections / Audits</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {timeline.results.map((row) => {
                      const isPresent = row.student_status === 'PRESENT';
                      const isAbsent = row.student_status === 'ABSENT';
                      const isUnmarked = row.student_status === 'UNMARKED';
                      const isCancelled = row.student_status === 'CANCELLED';

                      return (
                        <tr key={row.session_id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="px-6 py-3.5">
                            <span className="font-mono text-xs font-bold text-slate-900 block">{row.session_date}</span>
                            <span className="text-[11px] text-slate-400 font-mono">{row.start_time} - {row.end_time}</span>
                          </td>

                          <td className="px-6 py-3.5">
                            <span className="font-mono text-xs font-bold text-blue-700">{row.subject_code}</span>
                            <span className="text-xs text-slate-800 block font-medium line-clamp-1">{row.subject_name}</span>
                          </td>

                          <td className="px-6 py-3.5">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                              {row.session_type}
                            </span>
                            {row.batch && (
                              <span className="ml-1 text-[11px] font-mono text-slate-500 font-semibold">
                                Batch {row.batch}
                              </span>
                            )}
                          </td>

                          <td className="px-6 py-3.5 text-xs">
                            <span className="text-slate-800 font-medium block">{row.faculty_name}</span>
                            <span className="text-slate-400 text-[11px]">{row.room_name}</span>
                          </td>

                          <td className="px-6 py-3.5 text-center">
                            <span className={cn(
                              "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold",
                              row.session_status === 'CONDUCTED'
                                ? "bg-blue-50 text-blue-700 border border-blue-200"
                                : row.session_status === 'CANCELLED'
                                ? "bg-slate-100 text-slate-500 border border-slate-200"
                                : "bg-amber-50 text-amber-700 border border-amber-200"
                            )}>
                              {row.session_status}
                            </span>
                          </td>

                          <td className="px-6 py-3.5 text-center">
                            {isPresent && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle className="h-3 w-3" />
                                Present
                              </span>
                            )}
                            {isAbsent && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                <AlertTriangle className="h-3 w-3" />
                                Absent
                              </span>
                            )}
                            {isUnmarked && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
                                Unmarked
                              </span>
                            )}
                            {isCancelled && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-400 border border-slate-200">
                                Cancelled
                              </span>
                            )}
                          </td>

                          <td className="px-6 py-3.5 text-right text-xs">
                            {row.correction ? (
                              <span className={cn(
                                "inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold",
                                row.correction.status === 'APPROVED'
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-amber-50 text-amber-700 border border-amber-200"
                              )} title={row.correction.reason}>
                                Correction: {row.correction.status}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[11px]">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination Controls */}
              {timeline.pagination.total_pages > 1 && (
                <div className="px-6 py-3 border-t border-slate-200 flex items-center justify-between text-xs">
                  <span className="text-slate-500">
                    Page {timeline.pagination.page} of {timeline.pagination.total_pages}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!timeline.pagination.has_previous}
                      onClick={() => fetchTimeline(timelinePage - 1)}
                      className="h-8 px-2.5"
                    >
                      <ChevronLeft className="h-4 w-4 mr-1" />
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!timeline.pagination.has_next}
                      onClick={() => fetchTimeline(timelinePage + 1)}
                      className="h-8 px-2.5"
                    >
                      Next
                      <ChevronRight className="h-4 w-4 ml-1" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SUBJECT ANALYSIS & TRENDS */}
      {activeTab === 'subjects' && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/60">
              <h2 className="text-base font-bold text-slate-900">Subject-by-Subject Attendance Ledger</h2>
              <p className="text-xs text-slate-500 mt-0.5">Statutory calculations, faculty in-charge, and recent session attendance</p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-6 py-3.5">Subject</th>
                    <th className="px-6 py-3.5">Faculty</th>
                    <th className="px-6 py-3.5 text-center">Conducted</th>
                    <th className="px-6 py-3.5 text-center">Attended</th>
                    <th className="px-6 py-3.5 text-center">Absent</th>
                    <th className="px-6 py-3.5 text-center">Unmarked</th>
                    <th className="px-6 py-3.5 text-center">Authoritative %</th>
                    <th className="px-6 py-3.5 text-center">Recent Trend</th>
                    <th className="px-6 py-3.5 text-right">Last Attended</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {subject_breakdown.map((s) => {
                    const isSubDef = s.risk_category === 'DEFAULTER';
                    const isSubWarn = s.risk_category === 'WARNING';

                    return (
                      <tr key={s.subject_id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="px-6 py-3.5">
                          <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                            {s.subject_code}
                          </span>
                          <span className="font-bold text-slate-900 block mt-1">{s.subject_name}</span>
                          <span className="text-[11px] text-slate-400 font-semibold">{s.subject_type}</span>
                        </td>

                        <td className="px-6 py-3.5 text-xs">
                          <span className="font-semibold text-slate-800 block">{s.faculty_name}</span>
                          <span className="text-slate-400 font-mono text-[11px]">{s.faculty_email}</span>
                        </td>

                        <td className="px-6 py-3.5 text-center font-mono text-xs font-bold text-slate-700">
                          {s.total_conducted}
                        </td>

                        <td className="px-6 py-3.5 text-center font-mono text-xs font-bold text-emerald-700">
                          {s.attended}
                        </td>

                        <td className="px-6 py-3.5 text-center font-mono text-xs font-bold text-rose-700">
                          {s.absent}
                        </td>

                        <td className="px-6 py-3.5 text-center font-mono text-xs text-slate-500">
                          {s.unmarked}
                        </td>

                        <td className="px-6 py-3.5 text-center">
                          <span className={cn(
                            "inline-flex items-center px-2.5 py-1 rounded-full text-xs font-extrabold font-mono border",
                            isSubDef
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : isSubWarn
                              ? "bg-amber-50 text-amber-700 border-amber-200"
                              : "bg-emerald-50 text-emerald-700 border-emerald-200"
                          )}>
                            {s.attendance_percentage}%
                          </span>
                        </td>

                        {/* Recent Trend dots */}
                        <td className="px-6 py-3.5 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            {s.recent_sessions.map((sess, idx) => (
                              <span
                                key={idx}
                                title={`${sess.session_date}: ${sess.status}`}
                                className={cn(
                                  "h-2.5 w-2.5 rounded-full inline-block",
                                  sess.status === 'PRESENT'
                                    ? "bg-emerald-500"
                                    : sess.status === 'ABSENT'
                                    ? "bg-rose-500"
                                    : "bg-slate-300"
                                )}
                              />
                            ))}
                          </div>
                        </td>

                        <td className="px-6 py-3.5 text-right font-mono text-xs text-slate-600">
                          {s.last_attended_date || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: ENROLLMENT HISTORY & AUDIT */}
      {activeTab === 'history' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Division Enrollment Timeline (DATA-01) */}
          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-4">
            <h2 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-3 flex items-center gap-2">
              <History className="h-4 w-4 text-blue-600" />
              Division Enrollment Timeline (DATA-01)
            </h2>
            <div className="space-y-3">
              {enrollment_history.map((enr) => (
                <div key={enr.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 flex items-start justify-between">
                  <div>
                    <span className="font-bold text-xs text-slate-900 block">{enr.division_name}</span>
                    <span className="text-[11px] text-slate-500">Academic Year: {enr.academic_year}</span>
                    <span className="text-[11px] text-slate-400 block font-mono mt-0.5">
                      Enrolled: {enr.start_date} → {enr.end_date || 'Present (Active)'}
                    </span>
                  </div>
                  {enr.is_current ? (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Current
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600">
                      Historical
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Approved & Reviewed Corrections */}
          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-4">
            <h2 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-3 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-600" />
              Attendance Corrections & Overrides Log
            </h2>

            {corrections_summary.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs">
                No formal correction requests on record for this student.
              </div>
            ) : (
              <div className="space-y-3">
                {corrections_summary.map((c) => (
                  <div key={c.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs text-slate-900">
                        {c.subject_code} ({c.session_date})
                      </span>
                      <span className={cn(
                        "px-2 py-0.5 rounded text-[10px] font-bold border",
                        c.status === 'APPROVED' ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-700 border-amber-200"
                      )}>
                        {c.original_status} → {c.new_status} ({c.status})
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 italic">"{c.reason}"</p>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-100">
                      <span>Submitted by {c.requested_by_name}</span>
                      {c.reviewed_by_name && <span>Reviewed: {c.reviewed_by_name}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Institutional Audit Trail */}
          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-4 lg:col-span-2">
            <h2 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-3 flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-600" />
              Student Record Lifecycle & Audit Trail
            </h2>
            {audit_events.length === 0 ? (
              <div className="p-6 text-center text-slate-400 text-xs">
                No system modifications or status overrides logged for this student.
              </div>
            ) : (
              <div className="space-y-2">
                {audit_events.map((a) => (
                  <div key={a.id} className="p-3 rounded-lg border border-slate-100 bg-slate-50 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold text-slate-800">{a.action_type}</span>
                      <span className="text-slate-500 ml-2">{a.reason || 'Record updated'}</span>
                    </div>
                    <div className="text-right text-[11px] text-slate-400">
                      <span>{a.actor_name}</span> • <span>{new Date(a.timestamp).toLocaleDateString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'guardians' && (
        <div className="space-y-4">
          {guardianMsg && <Banner tone="green">{guardianMsg}</Banner>}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Add Verified Guardian Contact</h2>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs">
              <select
                aria-label="Relationship"
                value={guardianForm.relationship}
                onChange={(e) => setGuardianForm((p) => ({ ...p, relationship: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              >
                <option value="FATHER">Father</option>
                <option value="MOTHER">Mother</option>
                <option value="GUARDIAN">Guardian</option>
              </select>
              <input
                type="text"
                placeholder="Guardian Full Name"
                value={guardianForm.full_name}
                onChange={(e) => setGuardianForm((p) => ({ ...p, full_name: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <input
                type="email"
                placeholder="Email"
                value={guardianForm.email}
                onChange={(e) => setGuardianForm((p) => ({ ...p, email: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <input
                type="tel"
                placeholder="Phone"
                value={guardianForm.phone}
                onChange={(e) => setGuardianForm((p) => ({ ...p, phone: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <Button
                variant="primary"
                onClick={async () => {
                  if (!id || !guardianForm.full_name) return;
                  const res = await studentsApi.createGuardianContact({
                    student: Number(id),
                    ...guardianForm,
                  });
                  if (res.ok) {
                    setGuardianMsg('Guardian contact added.');
                    setGuardianForm({ relationship: 'FATHER', full_name: '', email: '', phone: '', is_primary: true });
                    const refreshed = await studentsApi.getGuardianContacts(Number(id));
                    const list = Array.isArray(refreshed.data) ? refreshed.data : refreshed.data?.results;
                    if (refreshed.ok && list) setGuardians(list);
                  } else {
                    setGuardianMsg(res.error?.message || 'The contact was not saved.');
                  }
                }}
              >
                Add Contact
              </Button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
            {guardians.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No guardian contacts registered for this student.</div>
            ) : (
              guardians.map((g: any) => (
                <div key={g.id} className="p-4 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-slate-900">
                      {g.full_name} <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">{g.relationship}</span>
                      {g.is_verified && (
                        <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">Verified</span>
                      )}
                    </div>
                    <div className="text-slate-500 mt-0.5">{g.email || 'No email'} • {g.phone || 'No phone'}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!g.is_verified && (
                      <Button
                        variant="secondary"
                        onClick={async () => {
                          const res = await studentsApi.verifyGuardianContact(g.id);
                          setGuardianMsg(res.ok ? 'Guardian contact verified.' : res.error?.message || 'Could not verify this contact.');
                          if (id) {
                            const refreshed = await studentsApi.getGuardianContacts(Number(id));
                            const list = Array.isArray(refreshed.data) ? refreshed.data : refreshed.data?.results;
                            if (refreshed.ok && list) setGuardians(list);
                          }
                        }}
                      >
                        Verify
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      onClick={async () => {
                        const res = await studentsApi.deleteGuardianContact(g.id);
                        if (!res.ok) setGuardianMsg(res.error?.message || 'Could not delete this contact.');
                        if (id) {
                          const refreshed = await studentsApi.getGuardianContacts(Number(id));
                          const list = Array.isArray(refreshed.data) ? refreshed.data : refreshed.data?.results;
                          if (refreshed.ok && list) setGuardians(list);
                        }
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* CONTACT STUDENT / PARENT MODAL */}
      <Dialog
        open={contactOpen}
        onClose={() => setContactOpen(false)}
        title="Student & Parent Communication Channel"
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-600">
            Official contact records registered with the Directorate of Technical Education and Institutional Registry:
          </p>

          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
            <div>
              <span className="text-slate-500 font-semibold block">Parent / Guardian:</span>
              <span className="text-sm font-bold text-slate-900">{student.parent_name || 'Not Recorded'}</span>
            </div>

            <div className="flex items-center justify-between py-1 border-t border-slate-200/60">
              <span className="text-slate-600 flex items-center gap-1.5 font-medium">
                <Phone className="h-3.5 w-3.5 text-slate-400" />
                Emergency Phone:
              </span>
              {student.parent_phone ? (
                <a
                  href={`tel:${student.parent_phone}`}
                  className="font-mono font-bold text-blue-700 hover:underline flex items-center gap-1"
                >
                  {student.parent_phone}
                  <ExternalLink className="h-3 w-3" />
                </a>
              ) : (
                <span className="text-slate-400">Not Provided</span>
              )}
            </div>

            <div className="flex items-center justify-between py-1 border-t border-slate-200/60">
              <span className="text-slate-600 flex items-center gap-1.5 font-medium">
                <Mail className="h-3.5 w-3.5 text-slate-400" />
                Parent Email:
              </span>
              {student.parent_email ? (
                <a
                  href={`mailto:${student.parent_email}?subject=Attendance%20Notice:%20${encodeURIComponent(student.full_name)}%20(${student.roll_number})`}
                  className="font-mono font-semibold text-blue-700 hover:underline flex items-center gap-1"
                >
                  {student.parent_email}
                  <ExternalLink className="h-3 w-3" />
                </a>
              ) : (
                <span className="text-slate-400">Not Provided</span>
              )}
            </div>

            <div className="flex items-center justify-between py-1 border-t border-slate-200/60">
              <span className="text-slate-600 flex items-center gap-1.5 font-medium">
                <Mail className="h-3.5 w-3.5 text-slate-400" />
                Official Student Email:
              </span>
              <a
                href={`mailto:${student.official_email}?subject=Attendance%20Status%20Advisory`}
                className="font-mono font-semibold text-blue-700 hover:underline flex items-center gap-1"
              >
                {student.official_email}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button variant="secondary" onClick={() => setContactOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </Dialog>

      {/* RAISE ACADEMIC CONCERN MODAL */}
      <Dialog
        open={concernOpen}
        onClose={() => setConcernOpen(false)}
        title="Raise Academic Concern to Leadership"
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-600">
            Submit a formal advisory or academic concern regarding <b>{student.full_name} ({student.roll_number})</b> to the Department Head (HOD) and Principal.
          </p>

          {concernSuccess && (
            <Banner tone="green">
              {concernSuccess}
            </Banner>
          )}

          <div className="space-y-3">
            <div>
              <label className="font-bold text-slate-700 block mb-1">Concern Category</label>
              <select
                value={concernCategory}
                onChange={(e) => setConcernCategory(e.target.value)}
                className="w-full h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 outline-hidden"
              >
                <option value="ATTENDANCE_DEFICIT">Critical Attendance Shortage</option>
                <option value="REPEATED_ABSENCE">Prolonged / Unexplained Absence</option>
                <option value="BEHAVIORAL_CONCERN">Disciplinary Advisory</option>
                <option value="OTHER">Medical / Personal Hardship</option>
                <option value="HOD_INTERVENTION_REQUIRED">Detention / Exam Ineligibility</option>
              </select>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">Severity Level</label>
              <select
                value={concernSeverity}
                onChange={(e) => setConcernSeverity(e.target.value)}
                className="w-full h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 outline-hidden"
              >
                <option value="LOW">Low (Informational Advisory)</option>
                <option value="MEDIUM">Medium (Requires Faculty Follow-up)</option>
                <option value="HIGH">High (HOD / Guardian Intervention Required)</option>
                <option value="CRITICAL">Critical (Impending Statutory Detention)</option>
              </select>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">Related Subject (Optional)</label>
              <select
                value={concernSubject}
                onChange={(e) => setConcernSubject(e.target.value)}
                className="w-full h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 outline-hidden"
              >
                <option value="">Institution-Wide / Overall Attendance</option>
                {subject_breakdown.map((s) => (
                  <option key={s.subject_id} value={s.subject_id}>
                    {s.subject_code} — {s.subject_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">Justification & Observed Details</label>
              <textarea
                value={concernDescription}
                onChange={(e) => setConcernDescription(e.target.value)}
                rows={4}
                placeholder="Detail the specific concern, missed sessions, previous contact attempts, or reasons submitted..."
                className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-900 outline-hidden focus:border-blue-500"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button variant="secondary" onClick={() => setConcernOpen(false)} disabled={concernSubmitting}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleRaiseConcern}
              disabled={concernSubmitting || !concernDescription.trim()}
              className="flex items-center gap-1.5"
            >
              <Send className="h-3.5 w-3.5" />
              {concernSubmitting ? 'Submitting...' : 'Submit Concern'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
