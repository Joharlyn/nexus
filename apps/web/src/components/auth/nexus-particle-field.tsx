'use client';

import { useEffect, useRef } from 'react';

// A single local-only canvas shared by the intro and both authentication routes.
export function NexusParticleField() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const root = canvas?.closest<HTMLElement>('.nexus-signature');
    const panel = root?.querySelector<HTMLElement>('.nexus-auth-brand');
    const main = root?.querySelector<HTMLElement>('main');
    const skip = root?.querySelector<HTMLButtonElement>('.nexus-intro-skip');
    if (!root) return;
    function staticFallback() { root!.dataset.fallback='true'; root!.removeAttribute('data-intro'); if(main)main.inert=false; }
    if (!canvas || !panel || !main || !skip) { staticFallback(); return; }
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof ResizeObserver === 'undefined') { staticFallback(); return; }
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const desktop = window.matchMedia('(min-width: 900px)');
    const capacity = 2400, tau = Math.PI * 2;
    const seeds = new Float32Array(capacity * 4), physics = new Float32Array(capacity * 5);
    let seed = 314159;
    for (let i = 0; i < seeds.length; i++) { seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; seeds[i] = seed / 4294967296; }
    const palette = ['rgba(48,150,170,.26)', 'rgba(74,195,213,.43)', 'rgba(111,225,239,.70)', 'rgba(205,252,255,.88)'];
    // The exact five strokes of the existing Nexus monogram, in normalized coordinates.
    const segments = [[0,1,0,0],[0,0,1,1],[1,1,1,0],[0,0,1,0],[0,1,1,1]];
    const ease = (v: number) => { const x = Math.max(0, Math.min(1, v)); return x*x*(3-2*x); };
    let w=1,h=1,bx=0,by=0,bw=1,bh=1,count=1400,frame=0,last=0,t=0,morph=0;
    let px=-9999,py=-9999,active=false,live=false,introStart=-1,deadline=0;
    let attempted=false;
    // One intro per auth-layout mount; hard reloads mount again, route switches do not.
    const markEnd=500, introEnd=1800;
    function finishIntro(focus=false) {
      const wasActive = introStart >= 0;
      introStart=-1; window.clearTimeout(deadline);
      root!.removeAttribute('data-intro'); main!.inert=false;
      if (wasActive && (focus || document.activeElement===skip)) main!.querySelector<HTMLElement>('input')?.focus();
    }
    function beginIntro(now: number) {
      if (attempted) return;
      attempted=true;
      if (motion.matches || !desktop.matches || document.hidden || document.activeElement?.closest('.nexus-auth-form-area')) { finishIntro(); return; }
      introStart=now; root!.setAttribute('data-intro','mark'); main!.inert=true;
      deadline=window.setTimeout(()=>finishIntro(),introEnd+500);
    }
    function resize() {
      const box=root!.getBoundingClientRect(), b=panel!.getBoundingClientRect();
      w=Math.max(1,box.width); h=Math.max(1,box.height); bx=b.left-box.left; by=b.top-box.top; bw=b.width; bh=b.height;
      const ratio=Math.min(window.devicePixelRatio||1,1.5,Math.sqrt(2200000/(w*h)));
      canvas!.width=Math.max(1,Math.round(w*ratio)); canvas!.height=Math.max(1,Math.round(h*ratio));
      ctx!.setTransform(canvas!.width/w,0,0,canvas!.height/h,0,0);
      count=Math.min(capacity,Math.max(1050,Math.round(bw*bh/300)));
    }
    function draw(now: number, dt: number) {
      const g=ctx!; g.clearRect(0,0,w,h);
      const target=root!.dataset.mode==='register'?1:0;
      morph+=(target-morph)*(1-Math.exp(-dt*3.5));
      const elapsed=introStart<0?Infinity:now-introStart;
      const intro=elapsed<introEnd;
      if (intro) {
        const phase=elapsed<markEnd?'mark':'reveal';
        if (root!.dataset.intro!==phase) root!.dataset.intro=phase;
      } else if(introStart>=0) finishIntro();
      const release=ease((elapsed-markEnd)/(introEnd-markEnd));
      const radius=Math.min(bw*.41,bh*.34)*(1+morph*.09), cx=bx+bw*.52,cy=by+bh*.39;
      const logoSize=Math.min(w,h)*.19, influence=Math.min(145,Math.max(76,bw*.18));
      const tilt=-.40+Math.sin(t*.23)*.12+morph*.16, ct=Math.cos(tilt),st=Math.sin(tilt);
      for(let band=0;band<4;band++) {
        g.fillStyle=palette[band]; g.beginPath();
        for(let i=band;i<count;i+=4) {
          const k=i*4,j=i*5,u=seeds[k],v=seeds[k+1],s=seeds[k+2],z0=seeds[k+3];
          const a=u*tau+t*(.11+s*.13),b=v*tau+t*.19;
          const shell=.15+s*.19,rr=.73+shell*Math.cos(b)+.055*Math.sin(a*3-t*.8);
          const x3=Math.cos(a)*rr,y3=Math.sin(a)*rr*.72+shell*Math.sin(b)*.44;
          const depth=Math.sin(a)*rr*.5+shell*Math.sin(b)*.6,scale=1/(1.15-depth*.37);
          let x=cx+(x3*ct-y3*st)*radius*scale,y=cy+(x3*st+y3*ct)*radius*scale;
          let size=(.43+band*.19)*scale;
          if(z0<.17) { // full-canvas ambient points: subdued behind the forms
            x=w*u+Math.sin(t*.17+v*9)*w*.025; y=h*v+Math.cos(t*.2+u*8)*h*.018; size=.35+s*.35;
          } else if(z0<.32) { // controlled data streams weaving toward the core
            const progress=(u+t*.035)%1, lane=(v-.5)*.20;
            x=bx+bw*(.02+progress*.96);
            y=by+bh*(.48+Math.sin(progress*Math.PI*2-.8)*.15+lane);
            size=.45+s*.55;
          }
          let boost=0;
          if(active&&!intro&&x>=bx&&x<=bx+bw&&y>=by&&y<=by+bh) {
            const ax=x-px,ay=y-py,d=Math.hypot(ax,ay);
            boost=Math.max(0,1-d/influence)**2;
            const inv=1/Math.max(d,1);
            physics[j+2]+=(ax-ay*.28)*inv*boost*920*dt;
            physics[j+3]+=(ay+ax*.28)*inv*boost*920*dt;
          }
          const damping=Math.exp(-dt*8);
          physics[j+2]=(physics[j+2]-physics[j]*24*dt)*damping;
          physics[j+3]=(physics[j+3]-physics[j+1]*24*dt)*damping;
          physics[j]+=physics[j+2]*dt; physics[j+1]+=physics[j+3]*dt;
          physics[j+4]=Math.max(boost,physics[j+4]*Math.exp(-dt*2.7));
          x+=physics[j]; y+=physics[j+1]; size+=physics[j+4]*.65;
          if(intro) {
            const seg=segments[Math.min(4,Math.floor(v*5))];
            const lx=w*.5+(seg[0]+(seg[2]-seg[0])*u-.5)*logoSize+(s-.5)*3.6;
            const ly=h*.43+(seg[1]+(seg[3]-seg[1])*u-.5)*logoSize+(z0-.5)*3.6;
            // Start with the monogram already formed; the same particles disperse into the live field.
            x=lx+(x-lx)*release; y=ly+(y-ly)*release;
            size=(.45+band*.16)*(1-release)+size*release;
          }
          g.moveTo(x+size,y); g.arc(x,y,size,0,tau);
        }
        g.fill();
      }
      // No stroked pointer path: the wake is the spring displacement of the actual particles.
    }
    function tick(now: number) {
      frame=0;if(!live)return;
      if(last&&now-last<15){frame=requestAnimationFrame(tick);return;}
      const dt=last?Math.min((now-last)/1000,.045):.016;last=now;t+=dt;draw(now,dt);frame=requestAnimationFrame(tick);
    }
    function stop() {
      if(frame)cancelAnimationFrame(frame);frame=0;last=0;live=false;active=false;physics.fill(0);
      root!.removeAttribute('data-live');finishIntro();
    }
    function sync() {
      if(motion.matches||!desktop.matches){attempted=true;stop();root!.dataset.fallback='true';return;}
      if(document.hidden){if(live)stop();return;}
      if(live)return;
      resize();live=true;const now=performance.now();beginIntro(now);
      // Paint before exposing the canvas, never reveal the old SVG while starting.
      draw(now,0);root!.removeAttribute('data-fallback');root!.dataset.live='true';frame=requestAnimationFrame(tick);
    }
    function move(e: PointerEvent) { if(!live||e.pointerType==='touch')return; const box=root!.getBoundingClientRect();px=e.clientX-box.left;py=e.clientY-box.top;active=true; }
    function leave(){active=false;}
    function skipIntro(){finishIntro(true);}
    function key(e: KeyboardEvent){if(e.key==='Escape'&&introStart>=0){e.preventDefault();skipIntro();}}
    const ro=new ResizeObserver(resize);ro.observe(root);ro.observe(panel);
    panel.addEventListener('pointermove',move,{passive:true});panel.addEventListener('pointerleave',leave);panel.addEventListener('pointercancel',leave);
    skip.addEventListener('click',skipIntro);document.addEventListener('keydown',key);document.addEventListener('visibilitychange',sync);
    motion.addEventListener('change',sync);desktop.addEventListener('change',sync);sync();
    return()=>{stop();ro.disconnect();panel.removeEventListener('pointermove',move);panel.removeEventListener('pointerleave',leave);panel.removeEventListener('pointercancel',leave);skip.removeEventListener('click',skipIntro);document.removeEventListener('keydown',key);document.removeEventListener('visibilitychange',sync);motion.removeEventListener('change',sync);desktop.removeEventListener('change',sync);};
  },[]);
  return <canvas ref={ref} className="nexus-signature-canvas" aria-hidden="true"/>;
}
