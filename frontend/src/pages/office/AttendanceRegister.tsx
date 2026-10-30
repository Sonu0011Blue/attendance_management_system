import { useEffect, useState } from 'react';
import { FileText, ArrowLeft, Download, CheckCircle2 } from 'lucide-react';
import { academicsApi, reportsApi } from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { useInstitution } from '../../context/InstitutionContext';
import { Button, Banner } from '../../components/ui';
import { useContextualBack } from '../../lib/navigation';

export default function AttendanceRegister() {
  useDocumentTitle('Official Attendance Register');
  const { goBack, fromTitle } = useContextualBack('/office');
  const { statutoryAttendanceThreshold } = useInstitution();

  const [divisions, setDivisions] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [selectedDivision, setSelectedDivision] = useState<string>('');
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchMasterData = async () => {
    setError(null);
    try {
      const [divRes, subjRes] = await Promise.all([
        academicsApi.getDivisions(),
        academicsApi.getSubjects(),
      ]);

      if (divRes.ok && divRes.data) {
        const divs = divRes.data.results || [];
        setDivisions(divs);
        if (divs.length > 0 && !selectedDivision) {
          setSelectedDivision(String(divs[0].id));
        }
      }
      if (subjRes.ok && subjRes.data) {
        setSubjects(subjRes.data.results || []);
      }
    } catch (e: any) {
      setError(e.message || 'Failed to load academic divisions.');
    }
  };

  useEffect(() => {
    fetchMasterData();
  }, []);

  const handleDownload = async (format: 'pdf' | 'csv' | 'docx' | 'deficiency_csv') => {
    if (!selectedDivision) return;
    setDownloading(format);
    setError(null);

    const divId = parseInt(selectedDivision);
    const subId = selectedSubject ? parseInt(selectedSubject) : undefined;
    const divObj = divisions.find((d) => d.id === divId);
    const divName = (divObj?.name || `Division_${divId}`).replace(/\s+/g, '_');

    try {
      let url = '';
      let filename = '';

      if (format === 'pdf') {
        url = reportsApi.getMonthlyPdfUrl({ division: divId, subject: subId });
        filename = `Attendance_Register_${divName}.pdf`;
      } else if (format === 'csv') {
        url = reportsApi.getMonthlyCsvUrl({ division: divId, subject: subId });
        filename = `Attendance_Register_${divName}.csv`;
      } else if (format === 'docx') {
        url = reportsApi.getMonthlyDocxUrl({ division: divId, subject: subId });
        filename = `Attendance_Register_${divName}.docx`;
      } else if (format === 'deficiency_csv') {
        url = reportsApi.getDeficiencyCsvUrl({ division: divId, subject: subId, threshold: statutoryAttendanceThreshold });
        filename = `Deficiency_Warning_${divName}.csv`;
      }

      await reportsApi.downloadReport(url, filename);
    } catch (e: any) {
      setError(e.message || 'Download failed.');
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={() => goBack()} title={`Back to ${fromTitle}`} className="h-9 w-9 p-0 flex items-center justify-center">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Official Attendance Register Exporter</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Statutory academic records certified for university reporting and examination hall ticket clearances
            </p>
          </div>
        </div>
      </div>

      {error && (
        <Banner tone="red">
          {error}
        </Banner>
      )}

      {/* Configuration Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="text-base font-bold text-slate-900 mb-4">Export Scope &amp; Parameters</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              Academic Division *
            </label>
            <select
              value={selectedDivision}
              onChange={(e) => setSelectedDivision(e.target.value)}
              className="w-full h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-800 outline-hidden focus:border-blue-500"
            >
              {divisions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} {d.code ? `(${d.code})` : ''} · Sem #{d.semester}
                </option>
              ))}
            </select>
            <span className="text-[11px] text-slate-400 mt-1 block">
              Division cohort whose attendance statement will be compiled.
            </span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              Subject Filter (Optional)
            </label>
            <select
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="w-full h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-800 outline-hidden focus:border-blue-500"
            >
              <option value="">All Subjects Aggregate (Cumulative Register)</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} - {s.name} ({s.subject_type})
                </option>
              ))}
            </select>
            <span className="text-[11px] text-slate-400 mt-1 block">
              Leave blank to export overall consolidated division attendance.
            </span>
          </div>
        </div>

        {/* Action Triggers */}
        <div className="mt-6 pt-6 border-t border-slate-100 flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            disabled={!selectedDivision || !!downloading}
            onClick={() => handleDownload('pdf')}
            className="flex items-center gap-2 text-xs"
          >
            <Download className="h-4 w-4" />
            {downloading === 'pdf' ? 'Generating PDF...' : 'Download Statutory Register (PDF)'}
          </Button>

          <Button
            variant="secondary"
            disabled={!selectedDivision || !!downloading}
            onClick={() => handleDownload('csv')}
            className="flex items-center gap-2 text-xs"
          >
            <FileText className="h-4 w-4 text-emerald-600" />
            {downloading === 'csv' ? 'Streaming CSV...' : 'Export Attendance Ledger (CSV)'}
          </Button>

          <Button
            variant="secondary"
            disabled={!selectedDivision || !!downloading}
            onClick={() => handleDownload('docx')}
            className="flex items-center gap-2 text-xs"
          >
            <FileText className="h-4 w-4 text-blue-600" />
            {downloading === 'docx' ? 'Generating DOCX...' : 'Word Format (DOCX)'}
          </Button>

          <Button
            variant="secondary"
            disabled={!selectedDivision || !!downloading}
            onClick={() => handleDownload('deficiency_csv')}
            className="flex items-center gap-2 text-xs text-rose-700 border-rose-200 hover:bg-rose-50"
          >
            <FileText className="h-4 w-4 text-rose-600" />
            {downloading === 'deficiency_csv' ? 'Streaming...' : `Deficiency Report (<${statutoryAttendanceThreshold.toFixed(0)}%)`}
          </Button>
        </div>
      </div>

      {/* Compliance Note */}
      <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 text-xs text-blue-800 space-y-1">
        <div className="font-bold flex items-center gap-1.5">
          <CheckCircle2 className="h-4 w-4 text-blue-600" />
          Statutory Verification Notice
        </div>
        <p>
          Generated registers strictly incorporate historical markings, division transfer continuity (`RULE-ATT-002`), and lab batch isolation (`RULE-ATT-003`). All exported figures match the authoritative database record.
        </p>
      </div>
    </div>
  );
}
