'use client';
import { useEffect, useRef } from 'react';

// Ambient variant of the Signature torus/data-stream field. No intro or pointer physics.
export function SettingsParticleField() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const parent = canvas?.parentElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !parent || !ctx || typeof ResizeObserver === 'undefined') return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const tau = Math.PI*2, count=1200;
    const seeds=new Float32Array(count*4);
    let seed=314159;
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
      const radius=Math.min(w*.43,h*.56),cx=w*.68,cy=h*.50;
      const tilt=-.40+Math.sin(t*.23)*.12,ct=Math.cos(tilt),st=Math.sin(tilt);
      for(let band=0;band<4;band++){
        ctx.fillStyle=palette[band];ctx.beginPath();
        for(let i=band;i<count;i+=4){
          const k=i*4,u=seeds[k],v=seeds[k+1],s=seeds[k+2],z0=seeds[k+3];
          const a=u*tau+t*(.11+s*.13),b=v*tau+t*.19;
          const shell=.15+s*.19,rr=.73+shell*Math.cos(b)+.055*Math.sin(a*3-t*.8);
          const x3=Math.cos(a)*rr,y3=Math.sin(a)*rr*.72+shell*Math.sin(b)*.44;
          const depth=Math.sin(a)*rr*.5+shell*Math.sin(b)*.6,scale=1/(1.15-depth*.37);
          let x=cx+(x3*ct-y3*st)*radius*scale,y=cy+(x3*st+y3*ct)*radius*scale,size=(.43+band*.19)*scale;
          if(z0<.17){x=w*u+Math.sin(t*.17+v*9)*w*.025;y=h*v+Math.cos(t*.2+u*8)*h*.018;size=.35+s*.35;}
          else if(z0<.32){const progress=(u+t*.035)%1,lane=(v-.5)*.20;x=w*(.02+progress*.96);y=h*(.48+Math.sin(progress*Math.PI*2-.8)*.15+lane);size=.45+s*.55;}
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
  return <canvas ref={ref} className="nexus-settings-particles" aria-hidden="true"/>;
}
