# 05R — Premium Educational Design System & Application Shell

## What this stage is (plain words)
The "frame" every Nexora module lives in, plus the shared parts each screen is built from:
buttons, cards, forms, menus, dialogs and notifications. Building them once means every later
module looks and behaves the same, works with a keyboard and screen reader, fits phones, and
switches language.

## Structure
```
AppProviders (React Query · Toasts · Tooltips · Auth)
└─ Router
   ├─ /login · /auth/callback · /auth/reset                 (public)
   └─ RequireAuth ─┬─ /onboarding                           (full screen)
                   └─ RequireWorkspace ─ AppShell
                        ├─ Sidebar (13 modules: Learn · Study tools · Explore · Track)
                        ├─ TopBar: context switcher · Ctrl+K palette · language · notifications · user
                        └─ <main> ErrorBoundary → page (lazy-loaded)
                              ├─ /settings/account · /settings/academics   (built)
                              └─ /, /learning, /subjects … /progress → ModulePage (honest "stage NNR")
```

## Built
- **Design tokens:** light-blue identity plus success/warning/danger colours (AA contrast),
  shadows and radius. Fonts: Inter, Noto Sans Tamil, Noto Sans Telugu.
- **Component kit:** 17 primitives and 6 Radix-based accessible overlays, plus toasts.
  See `docs/design/design-system.md`.
- **Shell:**
  - Collapsible sidebar that remembers its state; drawer on mobile.
  - Academic-context switcher in the top bar.
  - Command palette (Ctrl/⌘ K): jump to any module, switch context, create a context.
  - Language switcher that saves `ui_language` to your profile.
  - Honest empty notification inbox; the real notifications arrive in 10R.
  - User menu; skip link; per-page error boundary.
- **i18n:** i18next with English, Tamil and Telugu strings for the shell. All module text gets the
  full translation and review in 20R.
- **Settings:** the Account and Academic-contexts pages are rebuilt with the kit and grouped under
  `/settings/*` tabs. The old `/account` URL redirects there.
- **Performance:** routes are lazy-loaded and vendor libraries are split into cacheable chunks. The
  largest chunk is 229 kB (supabase-js); app code is 67 kB.
- **Browser tests:** Playwright on the system Microsoft Edge (no browser download), with axe
  accessibility checks on desktop and Pixel 7.

## Verification (actually executed)
| Check | Result |
|---|---|
| frontend vitest | **16 passed** (+5 shell tests: 13 nav modules, honest stage notice, Ctrl+K palette finds another context, Tamil from profile sets `lang="ta"`, settings tabs) |
| Playwright (Edge, desktop + Pixel 7) | **6 passed**: protected route redirects to login; **axe WCAG A/AA: 0 serious/critical violations**; no horizontal overflow |
| typecheck / lint / build | pass / pass / OK (chunks: app 67 kB, react 157 kB, supabase 229 kB, ui 124 kB, data 99 kB) |
| backend pytest / ruff | 53 passed / clean (unchanged) |
| Live (your account, browser pane) | shell shows your real context *B.E./B.Tech · IT · Semester 3*. Mobile drawer and 1280 px desktop sidebar both work. Switching to Tamil re-rendered the UI and saved `ui_language='ta'` in nexora-dev; switching back saved `'en'`. Fixed during the check: wrapping button labels and truncated long Tamil labels (now show a tooltip). |

## Follow-up: password visibility toggle (requested)
- Every password field (sign-in, sign-up, reset, add/change password) uses `PasswordInput`.
  The eye button toggles show/hide, keeps the typed value, and never submits the form.
- It is a real button with `aria-label` ("Show password" / "Hide password", translated to Tamil
  and Telugu), `aria-pressed` and `aria-controls`.
- Edge's own reveal button is hidden, so only one eye is shown.
- Verified: unit test (type switches password↔text, value kept, no submit), Playwright axe 6/6
  (still 0 serious violations), and visually on your Account → Password field.

## Database changes
None.

## Known limitations
- Module descriptions and some page text are English-only until 20R; navigation, top bar and
  module notices are already translated.
- The onboarding wizard keeps its own full-screen styling. It will move onto the kit when 07R
  extends subjects.
