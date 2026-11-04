# NEXORA — Permanent Light-Blue Design System
**Document ID:** DOC-DS-001  
**Status:** Approved  
**Milestone:** 02

---

## 1. Visual Direction & Design Philosophy

Nexora features a **permanent light-blue visual identity**. Educational software demands high clarity, minimal eye fatigue, and clear visual hierarchy for long study sessions.

### Core Principles
- **Pastel Blue Background:** Very light pastel blue (`#F3F8FF`) sets a calm, distraction-free environment.
- **Clean White Content Cards:** Content surfaces, notes, and chat panels use crisp white (`#FFFFFF`) to maximize contrast and focus.
- **Soft Blue Sidebar & Navigation:** Secondary navigation regions use soft blue tints (`#EAF3FF`) to establish clear hierarchy without harsh contrast lines.
- **No Default Dark Theme:** Nexora does not use a dark appearance by default.
- **Strict Distinction:** The dark appearance of the Antigravity developer IDE must NEVER be applied to the Nexora application interface.

---

## 2. Permanent Design Tokens

These design tokens are declared as CSS Custom Properties in `frontend/src/styles/tokens.css` and extended in `tailwind.config.ts`:

| Token Name | Hex Code | Purpose |
|---|---|---|
| `--nexora-bg-app` | `#F3F8FF` | Global application page background |
| `--nexora-surface-main` | `#FFFFFF` | Cards, panels, modals, content containers |
| `--nexora-surface-secondary` | `#EAF3FF` | Sidebars, navigation bars, secondary drawers |
| `--nexora-surface-highlight` | `#DCEBFA` | Selected items, active tabs, hover highlights |
| `--nexora-surface-subtle` | `#F7FAFF` | Form inputs, inner code blocks, subtle tags |
| `--nexora-border` | `#D7E5F5` | Card borders, table dividers, panel separators |
| `--nexora-primary` | `#2F6DB5` | Primary call-to-action buttons, active badges |
| `--nexora-primary-hover` | `#245A9B` | Hover state for primary buttons |
| `--nexora-focus` | `#1D75D1` | Keyboard accessibility focus rings (2px solid) |
| `--nexora-text-main` | `#17324D` | Headings, titles, high-priority primary body text |
| `--nexora-text-secondary` | `#526B84` | Supporting text, captions, metadata labels |

---

## 3. Accessibility & Contrast Verification (WCAG 2.2 AA / AAA)

Contrast ratios evaluated against Web Content Accessibility Guidelines (WCAG):

1. **Main Heading Text (`#17324D`) on Main Surface (`#FFFFFF`):**
   - **Contrast Ratio:** `12.8:1`
   - **Compliance:** **WCAG AAA** (Requirement >= 7.0:1)
2. **Main Heading Text (`#17324D`) on App Background (`#F3F8FF`):**
   - **Contrast Ratio:** `11.8:1`
   - **Compliance:** **WCAG AAA**
3. **Secondary Text (`#526B84`) on Main Surface (`#FFFFFF`):**
   - **Contrast Ratio:** `5.2:1`
   - **Compliance:** **WCAG AA** (Requirement >= 4.5:1)
4. **Primary Action Blue (`#2F6DB5`) with White Text (`#FFFFFF`):**
   - **Contrast Ratio:** `5.1:1`
   - **Compliance:** **WCAG AA** (Requirement >= 4.5:1)

---

## 4. Typography & Spacing Rules

- **Font Family:** Modern system font stack (`Inter`, `system-ui`, `-apple-system`, `BlinkMacSystemFont`, `"Segoe UI"`, `Roboto`, `sans-serif`).
- **Mathematical Typography:** KaTeX with standard Computer Modern Math fonts for mathematical equations.
- **Card Styling:** White surfaces (`#FFFFFF`) with subtle border (`1px solid #D7E5F5`), rounded corners (`border-radius: 0.75rem` / `12px`), and subtle elevation shadows (`box-shadow: 0 1px 3px rgba(47, 109, 181, 0.06)`).

