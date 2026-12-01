# Roadmap item 40 — Mobile, accessibility and browser compatibility

**Repository:** `Nick-av/Averidi-dashboard`  
**Branch:** `app-creation`  
**Roadmap requirement:** Test the entire customer journey on desktop, tablet and mobile. Verify keyboard navigation, visible focus, labels, contrast, dialog behavior, screen-reader announcements, responsive tables, upload controls and chart accessibility. Test supported browsers rather than assuming compatibility.

## Scope and preservation boundary

This item adds acceptance coverage around the existing hosted/PWA customer journey. It does not redesign the interface, change customer-facing behavior, alter dashboard calculations, modify the dashboard engine or introduce device-specific feature restrictions.

If an acceptance failure requires changing an existing customer-facing component or stylesheet, the exact file, cause, dependency and impact must be reviewed and approved before that product change is made. Tests must not be weakened to hide a real accessibility or responsive defect.

## Automated acceptance

Run:

```sh
npm ci
npx playwright install --with-deps chromium firefox webkit
npm run verify:mobile-accessibility
```

The browser matrix executes five full customer-journey runs:

- Chromium at desktop, tablet and mobile primary viewports
- Firefox at desktop, with responsive accessibility/layout scans at all three viewport profiles
- WebKit at desktop, with responsive accessibility/layout scans at all three viewport profiles

The same main workspace, Studio, upload-preview and generated-dashboard states receive responsive and axe-core scans at all three viewport sizes in every browser engine. The Chromium tablet and mobile runs also enable touch input and mobile browser emulation; the primary journey actions use touch taps at those sizes.

The test is run against the isolated HTTPS browser fixture and disposable `dashboard_test` database. Billing, customer records, integrations and production services are not used by the browser matrix.

Each run checks these viewport profiles on the workspace overview, Studio, upload preview and generated dashboard:

| Profile | Viewport |
|---|---:|
| Desktop | 1440 × 900 |
| Tablet | 768 × 1024 |
| Mobile | 390 × 844 |

## Acceptance assertions

- Keyboard: the workspace journey can be entered by keyboard and focused controls expose a visible focus indicator.
- Labels and uploads: the CSV upload control is a labelled file input and remains part of the tested journey.
- Contrast and semantics: axe-core checks WCAG 2.1 A and AA rules, including colour contrast, on each responsive viewport and tested page state.
- Dialogs and disclosures: dashboard page deletion must show a native confirmation dialog with a non-empty explanation; the Sales date-range disclosure opens by keyboard, moves focus into its controls, announces invalid date input, closes with Escape and restores focus.
- Screen-reader announcements: the Sales dashboard exposes a polite live status region and invalid date input is exposed as an alert.
- Responsive tables: dashboard charts expose their exact values in a semantic data table; the mobile table remains keyboard-scrollable.
- Chart accessibility: chart graphics expose an accessible name and their values are available in a semantic table; keyboard-operable drilldown controls have visible focus.
- Layout: each tested state is checked for document and body horizontal overflow at desktop, tablet and mobile widths.
- Browser compatibility: the same customer journey and its assertions run in Chromium, Firefox and WebKit rather than assuming that one browser's result applies to all.

## Evidence and completion status

Accessibility scan output is retained separately for each browser engine as `*-accessibility.json` in the CI artifact `dashboard-accessibility-<commit>-<attempt>`.

**Implementation status:** acceptance coverage and CI wiring committed; execution is pending. Item 40 must not be marked complete until all three browser-engine runs pass, all responsive viewport assertions pass, and the retained axe reports contain no WCAG 2.1 A/AA violations.

Playwright's WebKit engine is Safari-engine coverage; it is not a claim that the branded Safari application on macOS was directly launched. Chromium coverage likewise represents the Chromium engine rather than a separate branded Edge certification.
