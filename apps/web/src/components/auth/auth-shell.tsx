'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { NexusParticleField } from './nexus-particle-field';

export function AuthShell({ children }: { children: ReactNode }) {
  const register = usePathname() === '/register';
  return <div className="nexus-signature" data-intro="pending" data-mode={register?'register':'login'}>
    <div className="nexus-atmosphere" aria-hidden="true"/>
    <main className="nexus-auth">
      <aside className="nexus-auth-brand" aria-label="About Nexus">
        <div className="nexus-auth-brandmark"><svg aria-hidden="true" viewBox="0 0 40 40" className="size-10" fill="none"><rect width="40" height="40" rx="11" fill="#164e63"/><path d="M11 29V11l18 18V11M11 11h18M11 29h18" stroke="#a5f3fc" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/></svg><span>Nexus<span className="nexus-auth-brand-sub">API orchestration</span></span></div>
        <div className="nexus-auth-art" aria-hidden="true"/>
        <div className="nexus-auth-story" key={register?'register':'login'}><p className="nexus-auth-kicker"><span className="nexus-auth-dot"/> {register?'BUILD YOUR FIRST INTEGRATION':'BUILT FOR CONNECTIVITY'}</p><h2>{register?'Build connections.':'Everything works'}<br/><span>{register?'Beyond boundaries.':'Better connected.'}</span></h2><p>{register?'Connect independent systems and turn complex integrations into visual workflows.':'One workspace for your APIs, workflows and execution intelligence.'}</p></div>
        <div className="nexus-auth-footer"><span>01 / CONNECT</span><span>02 / ORCHESTRATE</span><span>03 / OBSERVE</span></div>
      </aside>
      <section className="nexus-auth-form-area" aria-label="Authentication"><div className="nexus-auth-form-inner">{children}</div></section>
    </main>
    <NexusParticleField/>
    <div className="nexus-intro-backdrop" aria-hidden="true"/>
    <div className="nexus-intro-ui"><button type="button" className="nexus-intro-skip">Skip intro <span aria-hidden="true">↗</span></button></div>
  </div>;
}
