import { describe, it, expect } from 'vitest';
import { readRole } from '../store/slices/authSlice';
import { normalizeRole } from '../pages/auth/Login';
import { ROLE_HOME } from '../components/Shell';

describe('Principal and Institute Office Roles Frontend Integration', () => {
  it('normalizes role strings for both principal and institute office', () => {
    expect(normalizeRole('PRINCIPAL')).toBe('principal');
    expect(normalizeRole('principal')).toBe('principal');
    expect(normalizeRole('INSTITUTE_OFFICE')).toBe('office');
    expect(normalizeRole('institute_office')).toBe('office');
    expect(normalizeRole('office')).toBe('office');
    expect(normalizeRole('HOD')).toBe('hod');
    expect(normalizeRole('ADMIN')).toBe('admin');
    expect(normalizeRole('FACULTY')).toBe('faculty');
  });

  it('resolves correct landing page URLs in ROLE_HOME', () => {
    expect(ROLE_HOME['principal']).toBe('/principal');
    expect(ROLE_HOME['office']).toBe('/office');
    expect(ROLE_HOME['faculty']).toBe('/faculty');
    expect(ROLE_HOME['hod']).toBe('/hod');
    expect(ROLE_HOME['admin']).toBe('/admin');
  });

  it('correctly reads stored user role for principal and office', () => {
    // Mock localStorage getCurrentUser
    const originalItem = localStorage.getItem('ams.auth.user');

    localStorage.setItem('ams.auth.user', JSON.stringify({ role: 'PRINCIPAL', email: 'principal@test.edu' }));
    expect(readRole()).toBe('principal');

    localStorage.setItem('ams.auth.user', JSON.stringify({ role: 'INSTITUTE_OFFICE', email: 'office@test.edu' }));
    expect(readRole()).toBe('office');

    if (originalItem) {
      localStorage.setItem('ams.auth.user', originalItem);
    } else {
      localStorage.removeItem('ams.auth.user');
    }
  });
});
