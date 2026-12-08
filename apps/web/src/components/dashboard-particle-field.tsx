'use client';
import { useEffect, useRef } from 'react';

// Dashboard signature: layered flowing data ribbons, independent of the auth canvas.
export function DashboardParticleField() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const parent = canvas?.parentElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !parent || !ctx || typeof ResizeObserver === 'undefined') return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const tau = Math.PI*2, count=840;
    const seeds=new Float32Array(count*4);
    let seed=271828;
    for(let i=0;i<seeds.length;i++){seed=(Math.imul(1664525,seed)+1013904223)>>>0;seeds[i]=seed/4294967296;}
    const palette=['rgba(48,150,170,.26)','rgba(74,195,213,.43)','rgba(111,225,239,.70)','rgba(205,252,255,.88)'];
    let w=1,h=1,t=0,last=0,frame=0;
    function resize(){
      if(!canvas||!parent||!ctx)return;
      const b=parent.getBoundingClientRect();w=Math.max(1,b.width);h=Math.max(1,b.height);
      const ratio=Math.min(window.devicePixelRatio||1,1.25,Math.sqrt(1800000/(w*h)));
      canvas.width=Math.max(1,Math.round(w*ratio));canvas.height=Math.max(1,Math.round(h*ratio));ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
      draw();
    }
    function draw(){
      if(!ctx)return;
      ctx.clearRect(0,0,w,h);
      for(let band=0;band<4;band++){
        ctx.fillStyle=palette[band];ctx.beginPath();
        for(let i=band;i<count;i+=4){
          const k=i*4,u=seeds[k],v=seeds[k+1],s=seeds[k+2],z=seeds[k+3];
          const progress=(u+t*(.026+s*.035))%1;
          const phase=progress*tau*1.12-t*.42;
          const lane=Math.floor(v*5)-2;
          const envelope=Math.sin(progress*Math.PI);
          const x=w*(.28+progress*.76);
          const y=h*(.49+.20*Math.sin(phase)+lane*.075*envelope+.12*Math.cos(phase*.75+lane*.45)+(z-.5)*.15);
          const size=(.38+band*.18+s*.25)*(.72+envelope*.42);
          ctx.moveTo(x+size,y);ctx.arc(x,y,size,0,tau);
        }
        ctx.fill();
      }
    }
    function tick(now:number){frame=0;if(motion.matches||document.hidden)return;if(!last||now-last>=30){t+=last?Math.min((now-last)/1000,.05):.016;last=now;draw();}frame=requestAnimationFrame(tick);}
    function sync(){if(frame)cancelAnimationFrame(frame);frame=0;last=0;if(!motion.matches&&!document.hidden)frame=requestAnimationFrame(tick);else if(motion.matches)draw();}
    const observer=new ResizeObserver(resize);observer.observe(parent);resize();sync();
    motion.addEventListener('change',sync);document.addEventListener('visibilitychange',sync);
    return()=>{if(frame)cancelAnimationFrame(frame);observer.disconnect();motion.removeEventListener('change',sync);document.removeEventListener('visibilitychange',sync);};
  },[]);
  return <canvas ref={ref} className="nexus-dashboard-particles" aria-hidden="true"/>;
}
