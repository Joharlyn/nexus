# Nexus — Phase 6 UI/UX

Visual direction: dark neutral surfaces, cyan interaction accent, Geist typography, compact navigation, semantic colors for execution outcomes. This is an initial design direction, not a claim of completed redesign.

6.1: metadata, brand mark, app shell, active links, responsive navigation, persistent account disclosure and sign-out. Verify desktop scroll, narrow viewport, keyboard focus and Escape, correct redirect on sign-out.

6.2: authentication and onboarding, dashboard/analytics and shared controls. 6.3: API registry, endpoints, credentials. 6.4: workflow editor, version lifecycle and execution views. 6.5: settings, responsive and accessibility pass across all routes. Group increments where practical.

Preserve session cookies, CSRF, server authorization, endpoint and workflow payloads, historical data, retry behavior and existing tests. No new backend feature scope. Browser E2E and user acceptance remain Phase 7. Mobile editor and all page-level responsive layouts are not yet validated.

## Recovered design references — 2026-12-07

The original “Propuesta de proyecto final” conversation established a professional, distinct developer-tool identity rather than a generic admin template. The supplied visual references emphasize compact dark dashboards, clear information hierarchy, a workflow canvas with a focused node inspector, execution logs with contextual details, and split-screen authentication. These are conceptual references, not a requirement to copy their layouts or introduce unsupported features. English UI copy remains consistent with the existing product.

Optional authentication exploration: [Casberry Particle Simulator](https://particles.casberry.in). Candidate directions: Interconnected Systems, Data Flow, Nexus Core, Ambient Field. Prefer a restrained data-flow/network motif if it improves the brand experience. Evaluate in 6.2, not 6.1. The original simulator-specific prompt was resupplied on 2026-12-07; it describes per-particle target/color updates, time, scales/opacities, optional controls and effects, allocation-free hot loops and finite coordinates. Its 20,000+ particle target is not a Nexus requirement.

Acceptance constraints: readable and keyboard-accessible authentication forms, decorative graphics hidden from assistive technology, reduced-motion and static fallback, adaptive density and resolution, pause when hidden, dispose graphics resources, no new runtime dependency or external script without justification and license/security review, preserve the existing CSP and session/CSRF contracts. Test actual performance before accepting the effect; omit it if it compromises usability or the delivery schedule. No particle implementation or license verification has been completed in 6.1.
