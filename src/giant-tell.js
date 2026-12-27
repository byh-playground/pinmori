import {project} from './art.js';
import { GiantStrikeGeometry } from './giant-strike.js';

// Only outline the actual working surfaces. The inner arc of a ball swing
// remains empty. A descending weapon's shaft never counts as a strike.
export function drawToolTell(r,unit,action,pattern) {
    const elapsed=action.durationMs-action.remainingMs;
    if(elapsed>pattern.warningMs+pattern.activeMs)return;
    const current=Math.min(1,elapsed/pattern.warningMs);
    const start=pattern.warningMs;
    const finish=start+pattern.activeMs;
    const end=GiantStrikeGeometry.sample(unit,action,finish);
    const zoom=r.camera.zoom;
    const color=current<1?'#ffb75e':'#fff5be';
    const w=2.5/zoom;
    const alpha=r.ctx.globalAlpha;
    r.ctx.globalAlpha=.78+.22*current;
    // Draw start and end, plus the edges of the sweep on the board.
    let prior=GiantStrikeGeometry.sample(unit,action,start);
    const arc=pattern.id==='wreck';
    const n=arc?20:1;
    for(let j=1;j<=n;j++){
        const next=j===n ? end : GiantStrikeGeometry.sample(unit,action,start+j*pattern.activeMs/n);
        for(let i=0;i<end.length;i++){
            const a=prior[i],b=next[i];
            const len=Math.hypot(b.x-a.x,b.y-a.y);
            if(len<1)continue;
            for(const side of [-1,1]){
                const x=side*(b.y-a.y)*b.radius/len, y=-side*(b.x-a.x)*b.radius/len;
                const from=project(a.x+x,a.y+y),to=project(b.x+x,b.y+y);
                if(b.ax!=null){
                    const p=project(side>0?a.ax:a.bx,side>0?a.ay:a.by);
                    const q=project(side>0?b.ax:b.bx,side>0?b.ay:b.by);
                    r.line(p.x,p.y,q.x,q.y,color,w);
                }else {
                    r.line(from.x,from.y,to.x,to.y,'#552524',w*2);
                    r.line(from.x,from.y,to.x,to.y,color,w);
                }
            }
        }
        prior=next;
    }
    for (const part of end) {
        if(part.ax!=null){
            const a=project(part.ax,part.ay),b=project(part.bx,part.by);
            r.line(a.x,a.y,b.x,b.y,color,w);
            r.ring(part.ax,part.ay,part.radius,color,w);
            r.ring(part.bx,part.by,part.radius,color,w);
        }else{
            r.ring(part.x,part.y,part.radius,'#663029',w*2.2);
            r.ring(part.x,part.y,part.radius,color,w);
        }
    }
    r.ctx.globalAlpha=alpha;
}
