# GCOE Kolhapur AMS Institutional Design System Specification

**Target Platform:** Government College of Engineering, Kolhapur — Attendance Management System (AMS)
**Standard Version:** 2.0 (Institutional Modern SaaS Baseline)
**Approved Sources:** Material Design 3 (M3), GOV.UK Design System, W3C WCAG 2.2 Level AA

---

## 1. Institutional Visual Identity

Government College of Engineering, Kolhapur (GCOE Kolhapur) is a premier state government engineering institution. Its digital platform must convey trust, precision, institutional authority, and high utility.

### Core Visual Principles
1. **Restrained Institutional Dignity:** A foundational navy blue (`#0F1B2D` to `#1E3A5F`) paired with clean slate surfaces (`#F8FAFC` to `#F1F5F9`) avoids playful startup neon tropes while maintaining crisp modern polish.
2. **High-Density Legibility:** College dashboards demand high information density. Data tables and schedules use tabular numerals (`font-variant-numeric: tabular-nums`) so decimal attendance figures (e.g. 74.9% vs 75.0%) and student PRNs align vertically with millimeter precision.
3. **Statutory Integrity:** Defaulter thresholds and compliance markers are dual-coded with color, explicit text labels, and assistive icons.
4. **Resilient Touch Ergonomics:** Controls in classrooms and laboratories adapt gracefully between 40px desktop precision and 48px thumb-friendly mobile targets.

---

## 2. Design Tokens: Color & Semantic Hierarchy

### 2.1 Brand & Neutral Surfaces
- **Institutional Navy (Primary Brand):**
  - `navy-900`: `#0F172A` (Deepest navy/slate, used for dark sidebars and contrast text)
  - `navy-800`: `#18304F` (Elevated dark surfaces, button hover states)
  - `navy-700`: `#1E3A5F` (Primary institutional brand anchor)
  - `navy-600`: `#254B7A` (Secondary brand interactive)
  - `navy-100`: `#EBF2FA` (Brand tint surfaces)
- **Accent (Interactive Primary):**
  - `accent-DEFAULT`: `#1E5FD1` (High-contrast accessible blue)
  - `accent-hover`: `#174EAE` (Pressed/hover state)
  - `accent-soft`: `#EFF5FE` (Subtle active indicator background)
- **Neutrals & Surfaces:**
  - `surface-canvas`: `#F8FAFC` (Canvas background)
  - `surface-card`: `#FFFFFF` (Surface card container)
  - `surface-subtle`: `#F1F5F9` (Muted input fills, table header rows)
  - `line-subtle`: `#E2E8F0` (Default card borders, dividers)
  - `line-strong`: `#CBD5E1` (Interactive control borders, focus outlines)
  - `ink-900`: `#0F172A` (Primary headings, high-emphasis text)
  - `ink-700`: `#334155` (Body text, labels, secondary headings)
  - `ink-500`: `#64748B` (Secondary microcopy, timestamps)
  - `ink-400`: `#94A3B8` (Placeholders, disabled text)

### 2.2 Semantic Status Tokens (Strictly Preserving Required Test Selectors)
Every status color maintains a **fill background**, a **subtle border/ring**, a **text color**, and a **solid dot/icon indicator**:

| Semantic State | Tone Name | Fill (`bg-*-fill`) | Border/Ring (`ring-*`) | Text (`text-*-text`) | Dot / Indicator (`bg-*-dot`) | Usage / Invariants |
|---|---|---|---|---|---|---|
| **Compliant / Success** | `green` | `#EBF7EE` (`bg-ok-fill`) | `#C2E7CA` | `#146332` (`text-ok-text`) | `#16A34A` (`bg-ok-dot`) | $\ge 75.0\%$ attendance; Approved corrections; Conducted lectures; Synced status |
| **Deficient / Danger** | `red` | `#FEF2F2` (`bg-bad-fill`) | `#FCD4D4` | `#B91C1C` (`text-bad-text`) | `#DC2626` (`bg-bad-dot`) | $< 75.0\%$ attendance (`RULE-ATT-001`); Rejected corrections; Clashes; Permanent discard |
| **Warning / Pending** | `amber` | `#FFFBEB` (`bg-warn-fill`) | `#FDE68A` | `#92400E` (`text-warn-text`) | `#D97706` (`bg-warn-dot`) | Incomplete records; Pending HOD review; Offline unsynced sessions; Due notices |
| **Institutional Info** | `info` | `#EFF6FF` (`bg-info-fill`) | `#BFDBFE` | `#1E40AF` (`text-info-text`) | `#1E3A5F` (`bg-info-dot`) | Scheduled sessions; Reviewed states; Division summaries; Active filter pills |
| **Neutral / Muted** | `gray` | `#F1F5F9` (`bg-mute-fill`) | `#CBD5E1` | `#475569` (`text-mute-text`) | `#94A3B8` (`bg-mute-dot`) | Draft records; Cancelled lectures; Inactive students; Archived entries |

---

## 3. Typography & Numerical Alignments

- **Primary Font Family:** Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif.
- **Type Scale:**
  - `Display / Page Header`: 24px (mobile) to 28px (desktop), font-bold (`font-bold text-ink-900 tracking-tight`).
  - `Section Header / H2`: 18px to 20px, font-semibold (`font-semibold text-ink-900`).
  - `Subheading / H3`: 15px to 16px, font-semibold (`font-semibold text-ink-900`).
  - `Body Standard`: 14px to 15px, font-normal (`text-[15px] text-ink-700 leading-normal`).
  - `Microcopy / Caption`: 12px to 13px, font-medium (`text-[13px] text-ink-500`).
  - `Badge / Pill`: 11px to 12px, font-semibold (`text-xs font-semibold uppercase tracking-wider`).
- **Tabular Numerics:** Mandated across all tables, PRN tags, timestamps, percentages, and session counts:
  ```css
  table, .tabular-nums {
    font-variant-numeric: tabular-nums;
  }
  ```

---

## 4. Spacing, Elevation & Shapes

- **Baseline Grid:** 4px / 8px incremental scale (spacing values: 4, 8, 12, 16, 20, 24, 32, 48px).
- **Border Radii:**
  - Small / Badges: `rounded-full` (M3 active pill destination)
  - Form Controls / Buttons: `rounded-lg` (8px standard)
  - Cards & Containers: `rounded-xl` (12px standard)
  - Modal Sheets & Dialogs: `rounded-2xl` (16px desktop, top-rounded on mobile)
- **Elevation & Depth:**
  - Level 0 (Flat): 1px border (`border border-line bg-white`).
  - Level 1 (Card): `shadow-[0_1px_3px_rgba(15,23,42,0.05),0_1px_2px_rgba(15,23,42,0.02)] border border-line`.
  - Level 2 (Hover / Active Card): `shadow-[0_4px_6px_-1px_rgba(15,23,42,0.07),0_2px_4px_-1px_rgba(15,23,42,0.04)]`.
  - Level 3 (Dialog / Drawer Overlay): `shadow-[0_20px_25px_-5px_rgba(15,23,42,0.1),0_8px_10px_-6px_rgba(15,23,42,0.1)]`.

---

## 5. Responsive Scaffolding Architecture

- **Desktop ($\ge 1024\text{px}$):**
  - Persistent left navigation sidebar (`w-64 bg-navy-900 text-white`).
  - Institutional top bar with college logo, title, offline sync alert, notification bell, and user account menu.
  - Generous max content container (`max-w-[1400px] mx-auto p-8`).
- **Tablet ($768\text{px} - 1023\text{px}$):**
  - Navigation drawer or rail collapsing on button toggle.
  - Multi-column grids adapt to 2-column or stacked layout.
- **Mobile Phones ($< 768\text{px}$):**
  - Top institutional header with quick role identifier and sync status.
  - Faculty bottom navigation bar with 4 core destinations (Today, Timetable, History, Corrections).
  - Attendance marking screen occupies full viewport height with fixed top meta banner, virtualized student list, and sticky bottom action tray.

---

## 6. Component Specifications

### 6.1 Buttons
- **Primary:** High-contrast blue (`bg-accent text-white hover:bg-accent-hover shadow-sm font-semibold rounded-lg`).
- **Secondary:** Clean white surface (`bg-white border border-line-strong text-ink-900 hover:bg-surface shadow-xs`).
- **Navy:** Institutional emphasis (`bg-navy-700 text-white hover:bg-navy-800`).
- **Danger:** Subtle red border (`bg-white border border-bad-ring text-bad-text hover:bg-bad-fill`).
- **Accessibility:** Minimum touch height 44px on mobile, 40px on desktop. Visible focus outline: `focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2`.

### 6.2 Data Tables
- Semantic `<table>` markup with `<thead>`, `<tbody>`, column headers (`<th scope="col">`), and row headers where applicable.
- Top cell alignment (`align-top`) per GOV.UK table guidelines.
- Alternating subtle hover states (`hover:bg-slate-50/80`).
- Mobile fallback: Responsive transformation into clear structured summary cards with explicit label-value pairs.

### 6.3 Form Controls & Error Summaries
- Inputs have distinct 1px border (`border-line-strong focus:border-accent focus:ring-2 focus:ring-accent/20`).
- Explicit `<label>` elements connected via `htmlFor` and unique `id`.
- Helper text / instructions placed directly below label before the field.
- Validation errors accompanied by error summary at top of screen and inline error text connected via `aria-describedby`.

### 6.4 Attendance Marking Roster (Core Workflow)
- Search filter with instant PRN / Name matching.
- Segmented filter chips: All, Unmarked, Absent, Present with live counts.
- Mode indicator explaining whether tap marks Absent (Mode 1) or Present (Mode 2).
- Student row: Roll call number, student name, masked PRN (last 4 digits in classroom mode), large tap button with immediate visual state feedback.
- Virtualization via `@tanstack/react-virtual` ensuring sub-millisecond scrolling over 80+ students.
- Sticky bottom action tray:
  - Unmarked count badge with warning tone if $>0$.
  - "Save Draft" button (persists to IndexedDB).
  - "Submit Attendance" button with final confirmation modal.
  - Offline sync status indicator.
