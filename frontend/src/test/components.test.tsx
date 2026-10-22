import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PctPill, RecordPill, MarkPill, SessionPill } from '../components/ui';

describe('UI Component Library & Statutory Invariants', () => {
  it('PctPill renders green when attendance is at or above statutory 75.0% threshold', () => {
    const { container } = render(<PctPill pct={75.0} />);
    expect(screen.getByText('75.0%')).toBeDefined();
    // Green tone check
    expect(container.firstChild).toHaveProperty('className');
    expect((container.firstChild as HTMLElement).className).toContain('bg-ok-fill');
  });

  it('PctPill renders red when attendance is strictly below 75.0% threshold (RULE-ATT-001)', () => {
    const { container } = render(<PctPill pct={74.9} />);
    expect(screen.getByText('74.9%')).toBeDefined();
    expect((container.firstChild as HTMLElement).className).toContain('bg-bad-fill');
  });

  it('RecordPill reflects correct statutory session states', () => {
    const { rerender } = render(<RecordPill state="draft" />);
    expect(screen.getByText('Draft')).toBeDefined();

    rerender(<RecordPill state="incomplete" />);
    expect(screen.getByText('Incomplete Records')).toBeDefined();

    rerender(<RecordPill state="finalized" />);
    expect(screen.getByText('Finalized')).toBeDefined();
  });

  it('MarkPill displays Present, Absent, and Unmarked accurately', () => {
    const { rerender } = render(<MarkPill mark="present" />);
    expect(screen.getByText('Present')).toBeDefined();

    rerender(<MarkPill mark="absent" />);
    expect(screen.getByText('Absent')).toBeDefined();

    rerender(<MarkPill mark="unmarked" />);
    expect(screen.getByText('Unmarked')).toBeDefined();
  });

  it('SessionPill renders Conducted, Cancelled, and Scheduled', () => {
    const { rerender } = render(<SessionPill status="conducted" />);
    expect(screen.getByText('Conducted')).toBeDefined();

    rerender(<SessionPill status="cancelled" />);
    expect(screen.getByText('Cancelled')).toBeDefined();

    rerender(<SessionPill status="scheduled" />);
    expect(screen.getByText('Scheduled')).toBeDefined();
  });
});
