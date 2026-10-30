import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import AdminDashboard from '../pages/admin/AdminDashboard';
import DataUploadCentre from '../pages/admin/DataUploadCentre';
import DataQualityDiagnostics from '../pages/admin/DataQualityDiagnostics';
import BackupRecovery from '../pages/admin/BackupRecovery';

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual('../lib/api');
  return {
    ...actual,
    operationsApi: {
      getOverview: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          data: {
            system_status: 'HEALTHY',
            active_database: 'dev.sqlite3',
            baseline_verified: true,
            counts: {
              users: { ADMIN: 1, FACULTY: 12, HOD: 4 },
              students_total: 420,
              students_active: 415,
              faculty_count: 12,
              departments: 4,
              divisions: 8,
              subjects: 24,
              rooms: 16,
              timetable_slots: 64,
              sessions_conducted: 180,
              attendance_records: 7200,
            },
            jobs: {
              total_imports: 5,
              active_jobs: 0,
              recent_jobs: [
                {
                  id: 101,
                  source_filename: 'sem6_students.csv',
                  dataset_type: 'STUDENTS',
                  status: 'COMPLETED',
                  file_hash: 'd3b07384d113edec49eaa6238ad5ff00',
                  total_rows: 60,
                  imported_rows: 60,
                  invalid_rows: 0,
                  created_at: new Date().toISOString(),
                },
              ],
              failed_jobs: 0,
            },
            alerts: [],
          },
        },
      }),
      getDataQuality: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          data: {
            status: 'HEALTHY',
            summary: {
              total_users: 18,
              students_total: 420,
              students_active: 415,
              departments_count: 4,
              divisions_count: 8,
              subjects_count: 24,
              timetable_slots: 64,
              physical_rooms: 16,
              sessions_conducted: 180,
              attendance_records_total: 7200,
            },
            anomalies: [],
            generated_at: new Date().toISOString(),
          },
        },
      }),
      getBackups: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          count: 1,
          results: [
            {
              id: 1,
              filename: 'ams_backup_20261026_120000.sqlite3',
              sha256_hash: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
              size_bytes: 450560,
              created_by: { id: 1, full_name: 'System Admin', email: 'admin@gcoek.ac.in' },
              notes: 'Pre-import baseline snapshot',
              is_verified: true,
              created_at: new Date().toISOString(),
            },
          ],
        },
      }),
      verifyBackups: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          baseline_verified: true,
          baseline_hash: '2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293',
          expected_hash: '2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293',
          verified_backups_count: 1,
          tampered_backups_count: 0,
        },
      }),
    },
  };
});

describe('Admin Operations Portal Frontend Components', () => {
  it('renders AdminDashboard with live KPIs and baseline safeguard banner', async () => {
    render(
      <HashRouter>
        <AdminDashboard />
      </HashRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Administration & Data Operations Portal')).toBeDefined();
      expect(screen.getByText(/Institutional Ledger Safeguard Active/i)).toBeDefined();
      expect(screen.getByText('420')).toBeDefined(); // students total
      expect(screen.getByText('sem6_students.csv')).toBeDefined();
    });
  });

  it('renders DataUploadCentre with dataset selector and reconciliation policies', () => {
    render(
      <HashRouter>
        <DataUploadCentre />
      </HashRouter>
    );

    expect(screen.getByText('Data Upload Centre')).toBeDefined();
    expect(screen.getByText('Student Ledger')).toBeDefined();
    expect(screen.getByText('Teaching Faculty')).toBeDefined();
    expect(screen.getByText('Update Existing (Upsert)')).toBeDefined();
    expect(screen.getByText(/Extract & Inspect Data/i)).toBeDefined();
  });

  it('renders DataQualityDiagnostics with healthy ledger banner and zero anomalies', async () => {
    render(
      <HashRouter>
        <DataQualityDiagnostics />
      </HashRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Database Integrity & Data Quality Diagnostics/i)).toBeDefined();
      expect(screen.getByText(/Database Ledger Status: HEALTHY/i)).toBeDefined();
      expect(screen.getByText('Zero Anomalies Detected')).toBeDefined();
    });
  });

  it('renders BackupRecovery with verified baseline invariant', async () => {
    render(
      <HashRouter>
        <BackupRecovery />
      </HashRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Backup Safeguards & Disaster Recovery')).toBeDefined();
      expect(screen.getByText('PROTECTED & VERIFIED')).toBeDefined();
      expect(screen.getByText('ams_backup_20261026_120000.sqlite3')).toBeDefined();
    });
  });
});
