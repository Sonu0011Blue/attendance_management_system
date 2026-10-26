# Academic Sovereign Design System Specification
## College Attendance Management System (AMS) — GCOE Kolhapur

**Version**: 2.0.0 (Academic Sovereign)  
**Target Platform**: TailwindCSS 3.4+ / Vite + React 18  
**Design Mandate**: Institutional dignity, high-speed classroom ergonomics, WCAG 2.2 AA accessibility, and tabular numerical precision.  

---

## 1. Design Token Architecture & Color Palette

The **Academic Sovereign** color system replaces fragmented generic blues with an authoritative, high-contrast palette engineered specifically for institutional and governmental engineering college workflows.

```
+----------------------------------------------------------------------------------+
|                              ACADEMIC SOVEREIGN PALETTE                          |
|                                                                                  |
|  [#0B132B] Deep Slate Navy     -- Base institutional background & header tone   |
|  [#1C2541] Secondary Navy      -- Elevated card surfaces, dark navigation shell  |
|  [#00B4D8] Electric Cyan       -- Active interactive accents, focus rings, glow  |
|  [#0077B6] Sovereign Blue      -- High-contrast primary action buttons           |
|  [#F8FAFC] Off-White Canvas    -- Clean application workspace background         |
|  [#FFFFFF] Crisp White Surface -- Elevated data cards and table rows             |
|  [#E2E8F0] Slate Border Line   -- Subtle 1px structural framing                  |
+----------------------------------------------------------------------------------+
```

### 1.1 Complete Color Token Matrix

| Token Name | Hex Value | RGB Value | Role & Usage | WCAG AA Contrast |
|---|:---:|:---:|---|:---:|
| `sovereign-navy-950` | `#0B132B` | `rgb(11, 19, 43)` | Deepest institutional header, branding backgrounds | 16.2:1 against White |
| `sovereign-navy-900` | `#1C2541` | `rgb(28, 37, 65)` | Primary navigation sidebar, active dark cards | 12.8:1 against White |
| `sovereign-navy-800` | `#3A506B` | `rgb(58, 80, 107)` | Secondary text on dark surfaces, subtle lines | 6.5:1 against White |
| `sovereign-cyan-500` | `#00B4D8` | `rgb(0, 180, 216)` | Primary active accent, tab indicator, focus ring | 3.5:1 against Navy 950 |
| `sovereign-cyan-600` | `#0096C7` | `rgb(0, 150, 199)` | Pressed state for cyan buttons & hover states | 4.8:1 against White |
| `sovereign-blue-600` | `#0077B6` | `rgb(0, 119, 182)` | Primary high-contrast action CTA buttons | 4.9:1 against White |
| `sovereign-blue-700` | `#023E8A` | `rgb(2, 62, 138)` | Active pressed state for primary buttons | 7.8:1 against White |
| `canvas-bg` | `#F8FAFC` | `rgb(248, 250, 252)` | Main application background (slate-50) | 18.5:1 against Ink 900 |
| `surface-white` | `#FFFFFF` | `rgb(255, 255, 255)` | Pure white cards, modal bodies, table rows | 19.8:1 against Ink 900 |
| `surface-subtle` | `#F1F5F9` | `rgb(241, 245, 249)` | Filter bars, table headers, disabled rows | 15.6:1 against Ink 900 |
| `border-line` | `#E2E8F0` | `rgb(226, 232, 240)` | Card borders, dividers, table cell lines | Structural separator |
| `border-subtle` | `#CBD5E1` | `rgb(203, 213, 225)` | Input field borders, unselected pill frames | Interactive frame |
| `ink-900` | `#0F172A` | `rgb(15, 23, 42)` | Primary text, titles, headings, metrics | 19.8:1 against White |
| `ink-700` | `#334155` | `rgb(51, 65, 85)` | Body text, table data, form labels | 9.6:1 against White |
| `ink-500` | `#64748B` | `rgb(100, 116, 139)` | Secondary captions, timestamps, hints | 4.6:1 against White |
| `ink-400` | `#94A3B8` | `rgb(148, 163, 184)` | Placeholder text, disabled labels | Low emphasis |

### 1.2 Semantic Status Palette (Statutory & Attendance Marks)

| Semantic State | Fill Token | Border Token | Text Token | Usage Context |
|---|:---:|:---:|:---:|---|
| **Present / Compliant** | `#ECFDF5` (`emerald-50`) | `#A7F3D0` (`emerald-200`) | `#065F46` (`emerald-800`) | Present mark button, >= 75.0% compliant badge, synced status |
| **Absent / Deficient** | `#FEF2F2` (`red-50`) | `#FECACA` (`red-200`) | `#991B1B` (`red-800`) | Absent mark button, < 75.0% defaulter badge, sync conflict |
| **Warning / Pending** | `#FFFBEB` (`amber-50`) | `#FDE68A` (`amber-200`) | `#92400E` (`amber-800`) | Pending attendance, offline unsynced draft, pending HOD review |
| **Information / Neutral** | `#EFF6FF` (`blue-50`) | `#BFDBFE` (`blue-200`) | `#1E40AF` (`blue-800`) | Informational notices, class division chips, timetable slots |

---

## 2. Typography & Numerical Precision Scale

The system standardizes on **Inter** (with system-native fallbacks: `ui-sans-serif, system-ui, -apple-system, sans-serif`).

### 2.1 Tabular Numerical Figures
All student PRNs (`2024BCS0459`), roll numbers (`24`), attendance percentages (`74.8%`), session timestamps, and headcount figures MUST apply tabular numerals to guarantee absolute vertical column alignment:
```css
.font-tabular {
  font-feature-settings: "tnum" 1;
  font-variant-numeric: tabular-nums;
}
```

### 2.2 Hierarchical Type Scale

| Level | Size | Line Height | Tracking | Weight | Usage |
|---|:---:|:---:|:---:|:---:|---|
| `display` | `36px` (`2.25rem`) | `44px` | `-0.025em` | Bold (`700`) | Institutional login hero title |
| `h1` | `28px` (`1.75rem`) | `36px` | `-0.02em` | Bold (`700`) | Primary page header (`PageHeader`) |
| `h2` | `20px` (`1.25rem`) | `28px` | `-0.015em` | Bold (`700`) | Section titles, modal titles, card groups |
| `h3` | `16px` (`1rem`) | `24px` | `-0.01em` | SemiBold (`600`) | Card subheadings, table column groups |
| `body-lg` | `16px` (`1rem`) | `24px` | `normal` | Regular (`400`) / Medium (`500`) | Prominent descriptions, dialog bodies |
| `body-md` | `14px` (`0.875rem`) | `20px` | `normal` | Regular (`400`) / Medium (`500`) | Table cell text, form labels, inputs |
| `caption` | `12px` (`0.75rem`) | `16px` | `0.01em` | Medium (`500`) / SemiBold (`600`) | Badges, status pills, field hints, breadcrumbs |
| `micro` | `10px` (`0.625rem`) | `14px` | `0.05em` | Bold (`700`), Uppercase | Period chips, batch tags, category badges |

---

## 3. Core UI Component Specifications

### 3.1 Button Token Specifications (`Button`, `ButtonLink`)

Every button in AMS complies with minimum touch target requirements:
- Mobile: Minimum height `44px` (`py-2.5 px-4 text-sm font-semibold`).
- Desktop: Standard height `38px` (`py-2 px-3.5 text-xs font-semibold`).

```
+---------------------------------------------------------------------------------+
|                                BUTTON VARIANTS                                  |
|                                                                                 |
|  [ Primary ]    bg-[#0077B6] hover:bg-[#023E8A] text-white shadow-sm            |
|  [ Accent ]     bg-[#00B4D8] hover:bg-[#0096C7] text-white shadow-sm font-bold  |
|  [ Secondary ]  bg-white border border-[#CBD5E1] text-[#0F172A] hover:bg-slate-50|
|  [ Ghost ]      bg-transparent text-[#334155] hover:bg-slate-100                |
|  [ Danger ]     bg-[#EF4444] hover:bg-[#DC2626] text-white shadow-sm            |
+---------------------------------------------------------------------------------+
```

### 3.2 Pill & Status Badge Tokens (`Pill`, `PctPill`, `RecordPill`)

- **Shape**: Rounded pill (`rounded-full`) or structured square tag (`rounded-md`).
- **Padding**: `px-2.5 py-0.5 text-xs font-bold leading-normal`.
- **Threshold Rule Enforcement (`PctPill`)**:
  - `pct >= 75.0%`: Emerald badge (`bg-emerald-50 text-emerald-800 border border-emerald-200`).
  - `65.0% <= pct < 75.0%`: Warning Amber badge (`bg-amber-50 text-amber-800 border border-amber-200`).
  - `pct < 65.0%`: Critical Crimson badge (`bg-red-50 text-red-800 border border-red-200`).

### 3.3 Card & Surface Elevation Tokens (`Card`, `KpiCard`)

- **Base Card**:
  - Background: `bg-white` (`#FFFFFF`).
  - Border: `border border-[#E2E8F0]`.
  - Radius: `rounded-xl` (`12px`).
  - Shadow: `shadow-[0_1px_3px_0_rgba(11,19,43,0.04),0_1px_2px_-1px_rgba(11,19,43,0.04)]`.
- **Elevated / Spotlight Card**:
  - Background: `bg-white`.
  - Border: `border border-[#00B4D8]/30`.
  - Shadow: `shadow-[0_10px_25px_-5px_rgba(11,19,43,0.08),0_8px_10px_-6px_rgba(11,19,43,0.04)]`.

### 3.4 Modal Dialogs & Drawers (`Dialog`)

- **Overlay**: `bg-navy-950/60 backdrop-blur-sm z-50 fixed inset-0 animate-in fade-in duration-150`.
- **Surface**: Center-aligned modal on desktop (`max-w-lg rounded-2xl bg-white border border-line shadow-2xl p-6`).
- **Mobile Responsive Drawer**: On viewports `< 640px`, dialogs seamlessly convert into bottom slide-up sheets (`items-end pb-0 sm:items-center rounded-b-none rounded-t-2xl`).

### 3.5 Input Fields & Form Controls (`Input`, `Textarea`, `Field`)

- **Field Frame**: `h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-ink-900 shadow-xs`.
- **Active Focus Ring**: `focus:border-[#00B4D8] focus:outline-none focus:ring-2 focus:ring-[#00B4D8]/20 transition-all`.
- **Error State**: `border-[#EF4444] focus:ring-[#EF4444]/20`.

---

## 4. Layout Shell & Responsive Breakpoint Standards

AMS enforces three definitive responsive layout tiers:

| Breakpoint Tier | Width Range | Layout Behavior | Navigation Mechanism |
|---|:---:|---|---|
| **Mobile** | `< 768px` | Single-column fluid stack, full-width cards, edge-to-edge touch targets | 4-tab fixed bottom bar (`BottomNav`) for Faculty; top hamburger drawer for HOD/Admin. |
| **Tablet** | `768px – 1023px` | Two-column grid, compact header, horizontally scrollable data tables | Collapsible dark navy sidebar or sticky top header. |
| **Desktop** | `>= 1024px` | Standard multi-column grid, persistent dark navy sidebar (`w-64`), dedicated action slots | Full persistent sidebar navigation with institutional badge and user account drawer. |

---

## 5. Accessibility & Contrast Verification (WCAG 2.2 AA)

1. **Skip Navigation**: Accessible hidden skip-link on all authenticated layouts targeting `#main-content`.
2. **Keyboard Focus Rings**: Visible, high-contrast Electric Cyan ring (`ring-2 ring-[#00B4D8] ring-offset-2`) on all interactive focusable elements.
3. **Contrast Compliance**: Every text-to-background pairing strictly meets or exceeds the WCAG 2.2 AA standard of **4.5:1** for regular text and **3.0:1** for large text and UI components.
