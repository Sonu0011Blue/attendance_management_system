import { useState, useRef, type ChangeEvent, type DragEvent } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Download,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { Card, PageHeader } from '../../components/ui';
import { operationsApi } from '../../lib/api';

const DATASETS = [
  {
    type: 'STUDENTS',
    label: 'Student Ledger',
    desc: 'University PRN, Class Roll No, Student Full Name, Official Email, Division, and Lab Batch.',
    formats: '.csv, .xlsx, .pdf',
  },
  {
    type: 'DEPARTMENTS',
    label: 'Departments',
    desc: 'Department Code (e.g. CSE) and Name. Import these first.',
    formats: '.csv, .xlsx',
  },
  {
    type: 'FACULTY',
    label: 'Teaching Faculty',
    desc: 'Faculty Full Name, Institutional Email, Department Code, and Contact Phone.',
    formats: '.csv, .xlsx',
  },
  {
    type: 'SUBJECTS',
    label: 'Curriculum & Subjects',
    desc: 'Subject Code (e.g. CS301), Subject Name, Department Code, Semester Number, and Type (THEORY/LAB).',
    formats: '.csv, .xlsx',
  },
  {
    type: 'DIVISIONS',
    label: 'Class Divisions',
    desc: 'Division Name (e.g. Division A), Semester Number, and Department Code.',
    formats: '.csv, .xlsx',
  },
  {
    type: 'TIMETABLE',
    label: 'Timetable Allocations',
    desc: 'Day, Start Time, End Time, Subject Code, Faculty Email, Room Name, and Division. Then create lectures in Timetable Setup.',
    formats: '.csv, .xlsx',
  },
];

const POLICIES = [
  {
    id: 'UPDATE_EXISTING',
    name: 'Update Existing (Upsert)',
    desc: 'Insert new records; safely update modified fields on existing records using primary identifiers. (Recommended)',
  },
  {
    id: 'CREATE_ONLY',
    name: 'Strict Create Only',
    desc: 'Insert newly observed records. Reject and fail if any duplicate identifier already exists.',
  },
  {
    id: 'SKIP_DUPLICATES',
    name: 'Skip Duplicates',
    desc: 'Insert new records and silently skip records that already exist in the database ledger.',
  },
  {
    id: 'REJECT_CONFLICTS',
    name: 'Reject On Conflict',
    desc: 'Strict transactional rollback: abort the entire import batch if any conflict or discrepancy is found.',
  },
];

export default function DataUploadCentre() {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedDataset, setSelectedDataset] = useState<string>('STUDENTS');
  const [selectedPolicy, setSelectedPolicy] = useState<string>('UPDATE_EXISTING');
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadResult, setUploadResult] = useState<any | null>(null);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      setFile(e.dataTransfer.files[0]);
      setError(null);
      setUploadResult(null);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setFile(e.target.files[0]);
      setError(null);
      setUploadResult(null);
    }
  };

  const handleUpload = async () => {
    if (!file) {
      setError('Please select or drag a CSV, Excel, or PDF document to upload.');
      return;
    }

    setUploading(true);
    setError(null);

    try {
      const res = await operationsApi.uploadFile(file, selectedDataset, selectedPolicy);
      if (res.ok && res.data) {
        setUploadResult(res.data);
      } else {
        setError(res.error?.message || 'File upload or extraction failed.');
      }
    } catch {
      setError('Network communication failed during file upload.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <PageHeader
        title="Data Upload Centre"
        subtitle="Ingest institutional student ledgers, faculty lists, curricula, or timetable schedules. The system computes SHA-256 integrity hashes, extracts tabular records, and detects columns automatically."
        actions={
          <Link
            to="/admin/jobs"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
          >
            Import Job History →
          </Link>
        }
      />

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <div className="flex items-center gap-2 font-bold">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
            Upload Failed
          </div>
          <p className="mt-1 text-red-700">{error}</p>
        </div>
      )}

      {/* Success Banner */}
      {uploadResult && (
        <Card className="border-emerald-200 bg-emerald-50/80 p-5 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-emerald-950">
                  Data Extracted Successfully — Job #{uploadResult.job?.id || uploadResult.job_id}
                </h3>
                <p className="mt-1 text-xs text-emerald-800">
                  Extracted <strong>{uploadResult.preview?.total_rows ?? 0} rows</strong> from{' '}
                  <code className="rounded bg-emerald-100 px-1 font-mono">{file?.name}</code>.
                  {uploadResult.preview?.invalid_rows > 0 ? (
                    <span className="ml-1 text-amber-700 font-semibold">
                      ({uploadResult.preview.invalid_rows} rows require review or correction).
                    </span>
                  ) : (
                    <span className="ml-1 text-emerald-700 font-semibold">
                      (All rows conform to statutory institutional schema).
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setUploadResult(null);
                  setFile(null);
                }}
                className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                Upload Another
              </button>
              <button
                type="button"
                onClick={() => navigate(`/admin/extraction/${uploadResult.job?.id || uploadResult.job_id}`)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 shadow-sm"
              >
                <span>Open Extraction Workbench</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </Card>
      )}

      {/* Step 1: Select Dataset Type */}
      <div className="space-y-3">
        <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Step 1: Select Target Academic Dataset
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {DATASETS.map((ds) => (
            <button
              key={ds.type}
              type="button"
              onClick={() => {
                setSelectedDataset(ds.type);
                setUploadResult(null);
              }}
              className={`text-left p-4 rounded-xl border transition-all ${
                selectedDataset === ds.type
                  ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-600/20 shadow-xs'
                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm text-slate-900">{ds.label}</span>
                <span className="text-[10px] uppercase font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                  {ds.formats}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">{ds.desc}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Step 2: Drag & Drop Dropzone */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Step 2: Upload Source File
          </label>
          <a
            href={`/api/v1/operations/templates/${selectedDataset}/?format=csv`}
            download={`${selectedDataset.toLowerCase()}_template.csv`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
          >
            <Download className="h-3 w-3" />
            Download {selectedDataset} CSV Template
          </a>
        </div>

        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center cursor-pointer transition-all ${
            isDragging
              ? 'border-blue-500 bg-blue-50/80 scale-[1.01]'
              : file
              ? 'border-emerald-400 bg-emerald-50/30'
              : 'border-slate-300 bg-white hover:border-slate-400 hover:bg-slate-50/50'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv, .xlsx, .xls, .pdf"
            onChange={handleFileChange}
            className="hidden"
          />

          {file ? (
            <div className="flex flex-col items-center gap-2">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600">
                <FileSpreadsheet className="h-7 w-7" />
              </div>
              <div className="text-sm font-bold text-slate-900">{file.name}</div>
              <div className="text-xs text-slate-500">
                {(file.size / 1024).toFixed(1)} KB • Ready for extraction
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setFile(null);
                  setUploadResult(null);
                }}
                className="mt-1 text-xs font-semibold text-red-600 hover:underline"
              >
                Remove file
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                <UploadCloud className="h-7 w-7" />
              </div>
              <div className="text-sm font-bold text-slate-900">
                Drag and drop your file here, or click to browse
              </div>
              <p className="text-xs text-slate-500 max-w-sm">
                Supports CSV (UTF-8, ISO-8859), Excel (.xlsx, .xls), and PDF documents up to 25 MB.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Step 3: Import Reconciliation Policy */}
      <div className="space-y-3">
        <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Step 3: Database Reconciliation Policy
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {POLICIES.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedPolicy(p.id)}
              className={`text-left p-3.5 rounded-xl border transition-all ${
                selectedPolicy === p.id
                  ? 'border-indigo-600 bg-indigo-50/50 ring-2 ring-indigo-600/20 shadow-xs'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="font-bold text-xs text-slate-900">{p.name}</div>
              <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">{p.desc}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Upload Action Button */}
      <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
        <button
          type="button"
          onClick={() => {
            setFile(null);
            setUploadResult(null);
          }}
          disabled={uploading || !file}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Reset
        </button>

        <button
          type="button"
          onClick={handleUpload}
          disabled={uploading || !file}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-6 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50 transition-all"
        >
          {uploading ? (
            <>
              <RefreshCw className="h-4 w-4 animate-spin" />
              <span>Extracting & Validating...</span>
            </>
          ) : (
            <>
              <UploadCloud className="h-4 w-4" />
              <span>Extract & Inspect Data</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
