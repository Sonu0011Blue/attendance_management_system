import { useState, type ChangeEvent } from 'react';
import { FileUp, Upload } from 'lucide-react';
import type { ClassKey, Student, StudentStatus } from '../../types';
import { CLASSES, CLASS_KEYS, COLLEGE } from '../../data/catalog';
import { useApp } from '../../store/AppStore';
import { Page } from '../../components/Shell';
import {
  Banner,
  Button,
  Card,
  Chips,
  Dialog,
  Empty,
  Field,
  PageHeader,
  Pill,
  SearchInput,
  Select,
  Textarea,
} from '../../components/ui';
import { useToast } from '../../components/Toast';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

type StatusFilter = 'all' | StudentStatus;
const PAGE = 50;

const StatusPill = ({ status }: { status: StudentStatus }) =>
  status === 'Active' ? <Pill tone="green">Active</Pill> : <Pill tone="gray">{status}</Pill>;

export default function Students() {
  useDocumentTitle('Student Roster & Import');
  const { students } = useApp();
  const [query, setQuery] = useState('');
  const [cls, setCls] = useState<ClassKey | 'all'>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<Student | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const q = query.trim().toLowerCase();
  const list = students.filter(
    (s) =>
      (cls === 'all' || s.classKey === cls) &&
      (status === 'all' || s.status === status) &&
      (!q || s.prn.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || s.email.includes(q)),
  );
  const shown = list.slice(0, limit);
  const count = (st: StudentStatus) =>
    students.filter((s) => (cls === 'all' || s.classKey === cls) && s.status === st).length;

  return (
    <Page>
      <PageHeader
        title="Student Management"
        subtitle={`${students.length} students enrolled in Computer Science & Engineering. Student records are permanent institutional assets; use Status to mark Inactive or Archived instead of deletion.`}
        actions={
          <Button variant="primary" onClick={() => setImportOpen(true)} className="font-bold shadow-sm">
            <Upload className="h-4 w-4" /> Import Excel / CSV
          </Button>
        }
      />

      <Card className="shadow-xs overflow-hidden">
        {/* Filter Controls Row */}
        <div className="flex flex-col gap-3 border-b border-line p-4.5 lg:flex-row lg:items-center bg-surface-subtle/40">
          <SearchInput
            value={query}
            onChange={(v) => { setQuery(v); setLimit(PAGE); }}
            placeholder="Search by PRN, student name, or institutional email…"
            className="lg:w-84"
          />
          <Select
            aria-label="Class"
            value={cls}
            onChange={(e) => { setCls(e.target.value as ClassKey | 'all'); setLimit(PAGE); }}
            className="lg:w-52 text-xs font-semibold"
          >
            <option value="all">All Classes &amp; Divisions</option>
            {CLASS_KEYS.map((k) => (
              <option key={k} value={k}>{CLASSES[k].label}</option>
            ))}
          </Select>
          <Chips<StatusFilter>
            value={status}
            onChange={(v) => { setStatus(v); setLimit(PAGE); }}
            options={[
              { value: 'all', label: 'All' },
              { value: 'Active', label: `Active (${count('Active')})` },
              { value: 'Inactive', label: `Inactive (${count('Inactive')})` },
              { value: 'Archived', label: `Archived (${count('Archived')})` },
            ]}
          />
          <span className="text-xs font-semibold text-ink-500 lg:ml-auto">
            Showing {Math.min(limit, list.length)} of {list.length} records
          </span>
        </div>

        {/* Master Desktop Data Table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface text-xs font-bold uppercase tracking-wider text-ink-500 border-b border-line">
              <tr>
                <th scope="col" className="px-5 py-3.5">PRN Number</th>
                <th scope="col" className="px-5 py-3.5">Student Full Name</th>
                <th scope="col" className="px-4 py-3.5">Program</th>
                <th scope="col" className="px-4 py-3.5">Sem</th>
                <th scope="col" className="px-4 py-3.5">Div</th>
                <th scope="col" className="px-5 py-3.5">Institutional Email</th>
                <th scope="col" className="px-4 py-3.5">Status</th>
                <th scope="col" className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((s) => (
                <tr key={s.prn} className="hover:bg-surface/60 transition-colors">
                  <td className="px-5 py-3.5 tabular-nums font-mono text-xs font-bold text-ink-900">{s.prn}</td>
                  <td className="px-5 py-3.5 font-bold text-ink-900">{s.name}</td>
                  <td className="px-4 py-3.5 text-ink-600 font-medium">B.Tech CSE</td>
                  <td className="px-4 py-3.5 text-ink-600">{CLASSES[s.classKey].sem}</td>
                  <td className="px-4 py-3.5 text-ink-600 font-bold">{CLASSES[s.classKey].div}</td>
                  <td className="px-5 py-3.5 text-ink-600 text-xs font-mono">{s.email}</td>
                  <td className="px-4 py-3.5"><StatusPill status={s.status} /></td>
                  <td className="px-5 py-3.5 text-right">
                    <Button size="sm" variant="secondary" onClick={() => setEditing(s)} className="text-xs font-semibold">
                      Change Status
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile Phone Card List */}
        <ul className="divide-y divide-line md:hidden">
          {shown.map((s) => (
            <li key={s.prn} className="flex items-center justify-between gap-3 p-4 hover:bg-surface transition-colors">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-ink-900">{s.name}</span>
                  <StatusPill status={s.status} />
                </div>
                <div className="text-xs text-ink-500 font-mono mt-0.5">
                  {s.prn} · {CLASSES[s.classKey].short}
                </div>
                <div className="truncate text-xs text-ink-500 font-mono mt-0.5">{s.email}</div>
              </div>
              <Button size="sm" variant="secondary" onClick={() => setEditing(s)}>
                Change
              </Button>
            </li>
          ))}
        </ul>

        {list.length === 0 && (
          <div className="py-16 text-center">
            <Empty title="No Students Found">
              <p>No student records match the specified search term or filter criteria.</p>
              {(query || cls !== 'all' || status !== 'all') && (
                <div className="mt-4">
                  <Button size="sm" variant="secondary" onClick={() => { setQuery(''); setCls('all'); setStatus('all'); }}>
                    Clear All Filters
                  </Button>
                </div>
              )}
            </Empty>
          </div>
        )}

        {list.length > limit && (
          <div className="border-t border-line p-3 text-center bg-surface-subtle/50">
            <Button variant="ghost" onClick={() => setLimit(limit + PAGE)} className="text-xs font-bold text-accent">
              Load {Math.min(PAGE, list.length - limit)} more students (Showing {limit} of {list.length})
            </Button>
          </div>
        )}
      </Card>

      {editing && <StatusDialog student={editing} onClose={() => setEditing(null)} />}
      {importOpen && <ImportDialog onClose={() => setImportOpen(false)} />}
    </Page>
  );
}

function StatusDialog({ student, onClose }: { student: Student; onClose: () => void }) {
  const { setStudentStatus } = useApp();
  const toast = useToast();
  const options = (['Active', 'Inactive', 'Archived'] as StudentStatus[]).filter((s) => s !== student.status);
  const [next, setNext] = useState<StudentStatus>(options[0]);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (reason.trim().length < 4) {
      setError('A mandatory reason is required for audit trail compliance.');
      return;
    }
    setSaving(true);
    try {
      await setStudentStatus(student.prn, next, reason.trim());
      toast(`${student.name} status updated to ${next}.`);
      onClose();
    } catch {
      toast('Failed to update student status on server.', 'warning');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Update Student Status"
      footer={
        <div className="flex gap-2.5">
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" disabled={saving} onClick={save} className="font-bold">
            {saving ? 'Updating…' : 'Save Status Change'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg bg-surface-subtle p-3.5 border border-line text-xs">
          <div className="font-bold text-sm text-ink-900">{student.name}</div>
          <div className="text-ink-600 font-mono mt-0.5">PRN: {student.prn} · {CLASSES[student.classKey].label}</div>
          <div className="mt-2 flex items-center gap-2">
            <span className="text-ink-500 font-medium">Current Status:</span>
            <StatusPill status={student.status} />
          </div>
        </div>

        <Field label="New Status Target">
          {(id) => (
            <Select id={id} value={next} onChange={(e) => setNext(e.target.value as StudentStatus)}>
              {options.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </Select>
          )}
        </Field>

        <Field label="Statutory Reason / Remark" required error={error} hint="Logged in the institutional immutable audit trail.">
          {(id) => (
            <Textarea
              id={id}
              value={reason}
              invalid={!!error}
              onChange={(e) => { setReason(e.target.value); setError(''); }}
              placeholder="e.g. Student cancelled admission / Transferred to another institution."
            />
          )}
        </Field>

        <div className="text-[11px] text-ink-500 leading-normal">
          <strong>Note:</strong> Inactive or Archived students are removed from classroom daily roll calls, but their historical marks and compliance records are permanently preserved.
        </div>
      </div>
    </Dialog>
  );
}

function parseCsv(text: string): { rows: Student[]; errors: string[] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows: Student[] = [];
  const errors: string[] = [];
  const start = /prn/i.test(lines[0] ?? '') ? 1 : 0;
  lines.slice(start).forEach((line, i) => {
    const [prn, name, cls, email] = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
    const classKey = CLASS_KEYS.find((k) => k === cls?.toUpperCase() || CLASSES[k].label === cls || CLASSES[k].short === cls);
    if (!/^\d{4}BCS\d{4}$/i.test(prn ?? '')) {
      errors.push(`Row ${i + start + 1}: invalid PRN format "${prn ?? ''}"`);
      return;
    }
    if (!name) {
      errors.push(`Row ${i + start + 1}: missing student name`);
      return;
    }
    if (!classKey) {
      errors.push(`Row ${i + start + 1}: unrecognized class "${cls ?? ''}"`);
      return;
    }
    const p = prn.toUpperCase();
    rows.push({
      prn: p,
      name,
      classKey,
      email: email || `${p.toLowerCase()}@${COLLEGE.emailDomain}`,
      status: 'Active',
      batch: `${CLASSES[classKey].div}1`,
    });
  });
  return { rows, errors };
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const { importStudents, students } = useApp();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<{ rows: Student[]; errors: string[] } | null>(null);
  const [excel, setExcel] = useState(false);
  const [loading, setLoading] = useState(false);
  const existing = new Set(students.map((s) => s.prn));

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setFile(f);
    const isExcel = /\.xlsx?$/i.test(f.name);
    setExcel(isExcel);
    setParsed(isExcel ? null : parseCsv(await f.text()));
  };

  const dupes = parsed ? parsed.rows.filter((r) => existing.has(r.prn)).length : 0;

  const confirm = async () => {
    if (!file) return;
    setLoading(true);
    try {
      const res = await importStudents(parsed ? parsed.rows : [], file.name, file);
      toast(`${res.added} students imported · ${res.skipped + (parsed?.errors.length || 0)} skipped.`);
      onClose();
    } catch {
      toast('Student import failed. Please verify the file structure.', 'warning');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Bulk Student Import (CSV / Excel)"
      wide
      footer={
        <div className="flex gap-2.5">
          <Button variant="ghost" onClick={onClose} disabled={loading}>Cancel</Button>
          <Button
            variant="primary"
            disabled={loading || (!excel && (!parsed || parsed.rows.length - dupes === 0))}
            onClick={confirm}
            className="font-bold shadow-sm"
          >
            {loading ? 'Importing Roster…' : `Import ${parsed ? parsed.rows.length - dupes : (file ? file.name : '')} Students`}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <label className="flex cursor-pointer flex-col items-center gap-2.5 rounded-xl border-2 border-dashed border-line-strong p-8 text-center hover:bg-surface-subtle transition-colors">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft text-accent">
            <FileUp className="h-6 w-6" />
          </div>
          <span className="text-base font-bold text-ink-900">
            {file ? file.name : 'Select or drop Excel (.xlsx) or CSV file'}
          </span>
          <span className="text-xs text-ink-500 max-w-sm">
            Mandatory columns: <strong className="text-ink-700">PRN</strong> (e.g. 2024BCS0001), <strong className="text-ink-700">Name</strong>, <strong className="text-ink-700">Class</strong> (e.g. TY-A), Email (optional)
          </span>
          <input type="file" accept=".csv,.xlsx,.xls" className="sr-only" onChange={onFile} />
        </label>

        {excel && (
          <Banner tone="info">
            <strong>Excel Spreadsheet Selected:</strong> Backend server validation will verify PRN uniqueness, division mapping, and upsert records directly into PostgreSQL.
          </Banner>
        )}

        {parsed && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              <Pill tone="green">{parsed.rows.length - dupes} valid new records</Pill>
              {dupes > 0 && <Pill tone="gray">{dupes} already exist (upserted)</Pill>}
              {parsed.errors.length > 0 && <Pill tone="red">{parsed.errors.length} syntax issues</Pill>}
            </div>

            {parsed.errors.length > 0 && (
              <ul className="max-h-28 overflow-y-auto rounded-lg bg-bad-fill p-3 text-xs text-bad-text border border-bad-border space-y-1">
                {parsed.errors.map((e, idx) => (
                  <li key={idx}>• {e}</li>
                ))}
              </ul>
            )}

            {parsed.rows.length > 0 && (
              <div className="max-h-60 overflow-auto rounded-lg border border-line">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-surface text-ink-500 font-bold border-b border-line">
                    <tr>
                      <th className="px-3 py-2">PRN</th>
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2">Class</th>
                      <th className="px-3 py-2">Email</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {parsed.rows.slice(0, 50).map((r) => (
                      <tr key={r.prn} className={existing.has(r.prn) ? 'text-ink-400 bg-surface-subtle/50' : 'hover:bg-surface'}>
                        <td className="px-3 py-2 font-mono tabular-nums">{r.prn}</td>
                        <td className="px-3 py-2 font-semibold text-ink-900">{r.name}</td>
                        <td className="px-3 py-2">{CLASSES[r.classKey].short}</td>
                        <td className="px-3 py-2 font-mono text-ink-600">{r.email}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
