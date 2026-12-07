'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import type { MouseEvent, ReactNode } from 'react';

export function AuthRouteLink({ href, className, children }: { href: '/login' | '/register'; className?: string; children: ReactNode }) {
  const router=useRouter();
  const pending=useRef<{animation: Animation; timer: number}|null>(null);
  useEffect(()=>()=>{ if(pending.current){window.clearTimeout(pending.current.timer);pending.current.animation.cancel();pending.current=null;} },[]);
  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const route=event.currentTarget.closest<HTMLElement>('.nexus-auth-route');
    if(!route||typeof route.animate!=='function')return;
    event.preventDefault();if(pending.current)return;
    const start=location.pathname;
    const animation=route.animate([{opacity:1,transform:'translateY(0)'},{opacity:0,transform:'translateY(-7px)'}],{duration:125,easing:'ease-in',fill:'forwards'});
    const timer=window.setTimeout(()=>{ if(location.pathname!==start){animation.cancel();pending.current=null;return;} router.push(href); if(pending.current)pending.current.timer=window.setTimeout(()=>{animation.cancel();pending.current=null;},900); },135);
    pending.current={animation,timer};
  }
  return <Link href={href} className={className} onClick={navigate}>{children}</Link>;
}
