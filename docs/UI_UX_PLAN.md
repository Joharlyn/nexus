# Nexus — Phase 6 UI/UX

Visual direction: dark neutral surfaces, cyan interaction accent, Geist typography, compact navigation, semantic colors for execution outcomes. This is an initial design direction, not a claim of completed redesign.

6.1: metadata, brand mark, app shell, active links, responsive navigation, persistent account disclosure and sign-out. Verify desktop scroll, narrow viewport, keyboard focus and Escape, correct redirect on sign-out.

6.2: authentication and onboarding, dashboard/analytics and shared controls. 6.3: API registry, endpoints, credentials. 6.4: workflow editor, version lifecycle and execution views. 6.5: settings, responsive and accessibility pass across all routes. Group increments where practical.

Preserve session cookies, CSRF, server authorization, endpoint and workflow payloads, historical data, retry behavior and existing tests. No new backend feature scope. Browser E2E and user acceptance remain Phase 7. Mobile editor and all page-level responsive layouts are not yet validated.

## Recovered design references — 2026-12-07

The original “Propuesta de proyecto final” conversation established a professional, distinct developer-tool identity rather than a generic admin template. The supplied visual references emphasize compact dark dashboards, clear information hierarchy, a workflow canvas with a focused node inspector, execution logs with contextual details, and split-screen authentication. These are conceptual references, not a requirement to copy their layouts or introduce unsupported features. English UI copy remains consistent with the existing product.

Optional authentication exploration: [Casberry Particle Simulator](https://particles.casberry.in). Candidate directions: Interconnected Systems, Data Flow, Nexus Core, Ambient Field. Prefer a restrained data-flow/network motif if it improves the brand experience. Evaluate in 6.2, not 6.1. The original simulator-specific prompt was resupplied on 2026-12-07; it describes per-particle target/color updates, time, scales/opacities, optional controls and effects, allocation-free hot loops and finite coordinates. Its 20,000+ particle target is not a Nexus requirement.

Acceptance constraints: readable and keyboard-accessible authentication forms, decorative graphics hidden from assistive technology, reduced-motion and static fallback, adaptive density and resolution, pause when hidden, dispose graphics resources, no new runtime dependency or external script without justification and license/security review, preserve the existing CSP and session/CSRF contracts. Test actual performance before accepting the effect; omit it if it compromises usability or the delivery schedule. No particle implementation or license verification has been completed in 6.1.

## 6.2 — Authentication & dashboard implementation

Original SVG data-flow artwork and a short CSS entrance animation, with a static reduced-motion presentation, were selected instead of importing Casberry code. Casberry remains optional; no WebGL runtime or third-party license is introduced. Login and registration keep their existing submission handlers, validation and session behavior. Dashboard retains the analytics contract, all metrics, UTC ranges, accessible daily counts and stale-request protection; execution performance is prioritized. Account disclosure closes on navigation. Browser and production-build acceptance remain required.

## 6.2b — Nexus Flow and persistent authentication layout

User feedback: static artwork was insufficient; retain the split composition but introduce continuous organic motion and a fading pointer wake inside the brand panel. The Casberry Aquaria reference inspires the original projected orbital particle field. The Canvas 2D implementation uses bounded typed arrays, adaptive density and DPR, visibility lifecycle cleanup, and a static SVG fallback on narrow screens or reduced motion. Shared auth route-group layout keeps the artwork mounted across Login and Register; a 300 ms entering form transition preserves the existing URLs and form handlers. No third-party code or dependency. Browser performance, continuity and interaction acceptance are pending.

## 6.2c — Nexus Signature Experience

Reference: user's portfolio video (2026-12-07). A compact terminal-inspired brand sequence gathers particles into the existing Nexus monogram, then disperses into the persistent authentication canvas. No fictitious backend health or loading percentage. The intro targets 2.4 seconds (2.75-second fail-open deadline), is skippable with a button or Escape, and plays once per sessionStorage session when eligible. Reduced motion and narrow viewports bypass the intro and retain static art. The ambient background uses subdued diagonal gradients; pointer influence is bounded spring displacement of particles rather than a separately drawn cursor line. Login and Register share a canvas, use distinct brand copy, and have short outgoing/incoming form motion. Existing submission handlers and public routes remain unchanged; no new dependencies or API changes. Real-browser integration, performance and accessibility acceptance pending.

## 6.2d — Signature intro refinement

User accepted the Signature visual direction and requested a longer, skippable introduction on every full load of the auth routes and removal of the obsolete SVG flash. The 4.8-second target includes 1.6 seconds of initialization, 1.1 seconds of formation, 0.8 seconds of logo hold and 1.3 seconds of dispersion; a 5.3-second JS fail-open deadline is retained. The auth shell renders an initial pending cover before hydration with an 8-second CSS fail-open, and the canvas draws before being made visible. Static artwork is reserved for reduced motion, narrow screens or unsupported canvas. Intro is once per shared layout mount (no sessionStorage gate), not repeated on internal Login/Register navigation. Skip and Escape remain available during the active intro. This does not simulate backend health or true network loading. Browser acceptance pending.

## 6.2e — Final initialization polish

The approved Signature experience is preserved. The boot field now drifts continuously before gathering into the monogram. A shared elapsed-time value drives the decorative activity bar, cyan wordmark glow and particle energy. Initialization extends to 2.4 seconds; formation (1.1 s), hold (0.8 s) and reveal (1.3 s) are unchanged, yielding 5.6 seconds total. This is brand animation, not a measure of backend readiness. Skip, Escape, reduced-motion and narrow-screen fallback, repeat on auth-layout mount, route continuity, and first-paint SVG suppression remain unchanged. Browser acceptance pending.

## 6.2f — Logo-only introduction

Supersedes the initialization sequence in 6.2c–6.2e. The loading-style screen, activity bar, wordmark glow, and convergence phase are removed. The first canvas frame shows the existing particle monogram fully formed for 500 ms, followed by the unchanged 1,300 ms dispersion and backdrop reveal (1.8 s total). A plain dark cover before hydration prevents an old SVG or form flash. Skip, Escape, reduced-motion and narrow-screen fallback, replay on auth-layout mount, the fail-open safeguards and continuity between auth routes remain. No changes to the final authentication layout, live particle field, route transitions, forms, Dashboard or backend. Browser acceptance pending.

## 6.2 acceptance and 6.3 — Resource management

The user accepted the final 6.2f logo-only introduction on 2026-12-07. Local production build, lint, 128 frontend tests and diff checks passed; no claim of a completed mobile or accessibility audit. The accepted authentication artwork and route transitions are preserved.

6.3 adds a 400 ms reduced-motion-aware platform entrance after AuthGuard accepts the session, scoped resource surfaces and semantic HTTP method labels, client-side API search, and on-demand API and credential creation forms. Existing endpoint testing, credential validation, write-only secret clearing and request contracts remain unchanged. Browser acceptance and regression pending. No backend or dependency changes.

## 6.3 technical evidence and 6.4a — Workflow Studio

6.3 production build, lint and 128/128 Web tests passed locally on 2026-12-07; video shows API list, creation panel, API details, endpoint testing view, credentials and authenticated navigation. This does not establish full mutation, keyboard or responsive acceptance.

6.4a introduces client-side workflow search, an on-demand create form, a scoped studio surface with node/connection counts, responsive palette/canvas/inspector layout, semantic node accents and refined controls. Existing workflow graph payloads, lifecycle guards, version selection, validation, persistence and execution requests are unchanged. Auth introduction and resource views remain unchanged. Browser and build verification pending.

### 6.4a refinement / 6.4b — Directional ports and execution console

6.4a production build, lint and 128 frontend tests passed locally on 2026-12-07. Browser recording demonstrated studio navigation and the limitation of fixed side ports. The refinement adds distinct input/output ports on all four sides where node rules permit, reconnect validation, and an immutable display projection for old edges. Ordinary selected ports persist as existing handle strings; conditional branch aliases normalize to the exact canonical true/false engine contract, and the visible branch output side is chosen from relative geometry rather than stored. No published graph is rewritten. The execution list adds a compact table and local search/status filtering; details retain polling, retry, condition and safe diagnostic semantics. Authentication remains unchanged. New regression and browser acceptance pending.

## 6.5 — Global workspace polish

6.4a/6.4b local production build, lint and 134/134 Web tests passed on 2026-12-07, including six directional-port tests. The browser recording shows directional connections and execution history/details; persistence, publication, execution and responsive acceptance remain for QA. Global polish unifies dashboard and workspace surfaces, corrects chart label alignment and integer tick spacing, adds real workspace/account metadata using the existing read-only profile contract, refreshes it after confirmed settings changes, improves settings labels and stale-state feedback, and increases canvas connection contrast. Login/Register files and intro CSS are unchanged. No new dependencies or backend/schema changes. Build and browser acceptance pending.

## 6.6 — Focused workspace refinement

Following the user's review of 6.5, settings becomes a dedicated scene reached through Account settings, with account/workspace navigation, a close action returning to a validated internal route, and a subtle ambient variant of the existing Signature particle geometry (no intro, no pointer interaction). Profile/name permission and mutation contracts remain unchanged. API and credential creation use native modal dialogs with explicit Cancel/close; refresh is aligned in the header and unavailable while editing credentials. Dashboard gains a branded control-center header, APIs gain a compact service catalog, and the persistent sidebar is inset with a subtle active indicator. Panel entrances respect reduced motion, with no forced remount of the editor. No auth files, backend, schemas or dependencies changed. Build and browser acceptance pending.

## 6.7 — Final visual refinement

Dashboard gains a scoped animated data-ribbon canvas with reduced-motion and visibility handling. API editing uses the existing modal dialog with local error feedback and draft reset on reopen. Sidebar navigation and Settings close use native view transitions where available, with bounded waiting for the route commit and an entry-fade fallback; settings section changes retain draft state. Name validation is derived using the existing normalization contract, and invalid or unchanged values cannot be submitted. The close button retains accessible Escape behavior without the visible ESC caption. No authentication, backend or dependency changes. Browser acceptance and full build pending.
