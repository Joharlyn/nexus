'use client';
import { useEffect, useId, useRef, type ReactNode } from 'react';

export function ResourceDialog({ title, busy, onClose, children }: { title: string; busy: boolean; onClose: () => void; children: ReactNode }) {
  const ref=useRef<HTMLDialogElement>(null);
  const id=useId();
  useEffect(()=>{
    const dialog=ref.current;
    if(!dialog)return;
    const trigger=document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    return()=>{if(dialog.open)dialog.close();if(trigger?.isConnected)requestAnimationFrame(()=>{if(trigger.isConnected&&document.activeElement===document.body)trigger.focus();});};
  },[]);
  return <dialog ref={ref} aria-labelledby={id} className="nexus-resource-dialog" onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <header className="flex items-center justify-between gap-4 border-b border-[#30434d] px-5 py-4 sm:px-6"><h2 id={id} className="text-lg font-semibold">{title}</h2><button type="button" onClick={onClose} disabled={busy} aria-label="Close dialog" className="nexus-secondary-action text-xl leading-none">×</button></header>
    <div className="p-5 sm:p-6">{children}</div>
  </dialog>;
}
