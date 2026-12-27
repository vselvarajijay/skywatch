// Skywatch Sim: the replay engine without its own interface. The page in ../index.html loads this document in a
// hidden frame and asks it to paint three canvases (top down, cockpit, chase) for one flight at one time, each
// with the recorded path and the path Skywatch-1 predicted.
if(simMode){
  const INK='#f3f4f9',SOFT='#a2a8bc',NIGHT='#11131c',PINK='#ff8acb',OLD='#a48cff',GOOD='#2bb0c0',MISS='#e38c16';
  const MONO='"JetBrains Mono",ui-monospace,monospace';
  const read=async name=>(await fetch('data/'+name)).json();
  const forecasts=await read('skywatch-forecasts.json');
  const leads=forecasts.lead_s,horizons=leads.slice(1).map(lead=>(lead+10)/60);
  const NM=1852;
  function index(doc){
    const byAircraft=new Map();
    doc.minutes.forEach((rows,minute)=>{
      for(const [id,...values] of rows){
        if(!byAircraft.has(id))byAircraft.set(id,new Map());
        byAircraft.get(id).set(minute,{minute,at:minute*60,values});
      }
    });
    return byAircraft;
  }
  const latest=index(forecasts);
  // The first public weights (step 2,000) on the same minutes, fetched the first time the page compares.
  let older=null,olderAsked=null;
  const loadOlder=()=>olderAsked??=read('skywatch-forecasts-step-2000.json').then(doc=>{older=index(doc);})
    .catch(error=>{olderAsked=null;throw error;});
  const metresApart=(a,b)=>flightViewMetresPerDegree*Math.hypot(a.lat-b.lat,(a.lon-b.lon)*Math.cos(a.lat*radians));

  // The recorded position of an aircraft, or null where the recording has no reports to interpolate.
  function recorded(id,at){
    if(at<0 || at>recordingSeconds)return null;
    const p=trafficPositionsAt(at,false,id).get(id);
    if(!p || p.status==='lastSeen')return null;
    const smooth=p.segment.kind?null:flightViewSmoothPosition(p.segment.points,at);
    return {point:p,lat:smooth?.lat??p.lat,lon:smooth?.lon??p.lon,alt:flightSceneAltitude(smooth?{...p,alt:smooth.alt??p.alt}:p,at)};
  }
  // The newest forecast no more than two minutes old.
  function forecastAt(id,at,from=latest){
    const rows=from.get(id),minute=Math.floor(at/60);
    if(!rows)return null;
    for(let m=minute;m>minute-2;m--)if(rows.has(m))return prepared(id,rows.get(m));
    return null;
  }
  // Points of a forecast at the model's horizons. The model reads sea-level altitude and the scenery uses its
  // own altimeter correction, so the whole path moves by their difference at the start, a few tens of feet.
  function prepared(id,row){
    if(row.points)return row;
    row.points=leads.map((lead,i)=>({at:row.at+lead,lat:row.values[3*i]/1e4,lon:row.values[3*i+1]/1e4,alt:row.values[3*i+2]*10}));
    const start=recorded(id,row.at+leads[0]);
    const lift=start?clamp(start.alt-row.points[0].alt,-400,400):0;
    for(const p of row.points)p.alt+=lift;
    return row;
  }
  // The model gives five positions. A cubic through them, passing each one exactly, draws the path between.
  function predicted(row,at){
    const p=row.points;
    if(at<p[0].at || at>p.at(-1).at)return null;
    const i=Math.max(0,p.findIndex(q=>q.at>=at)-1),a=p[i],b=p[i+1],span=b.at-a.at,u=(at-a.at)/span;
    const slope=(j,key)=>{
      if(j===0)return (p[1][key]-p[0][key])/(p[1].at-p[0].at);
      if(j===p.length-1)return (p[j][key]-p[j-1][key])/(p[j].at-p[j-1].at);
      const h0=p[j].at-p[j-1].at,h1=p[j+1].at-p[j].at;
      return ((p[j][key]-p[j-1][key])/h0*h1+(p[j+1][key]-p[j][key])/h1*h0)/(h0+h1);
    };
    const u2=u*u,u3=u2*u,mix=key=>a[key]*(2*u3-3*u2+1)+slope(i,key)*span*(u3-2*u2+u)+b[key]*(3*u2-2*u3)+slope(i+1,key)*span*(u3-u2);
    return {at,lat:mix('lat'),lon:mix('lon'),alt:mix('alt')};
  }
  // Sample times that thin out with distance, so a 15-minute path costs little more than a one-minute path.
  function sampleTimes(from,to){
    const times=[];
    for(let at=from;at<to;at+=at-from<20?1:at-from<90?3:8)times.push(at);
    times.push(to);
    return times;
  }
  function paths(id,at,minutes,from=latest){
    const forecast=forecastAt(id,at,from),until=at+minutes*60;
    const actual=[];
    for(const t of sampleTimes(at,Math.min(until,recordingSeconds))){
      const p=recorded(id,t);
      if(!p)break;
      actual.push({at:t,...p});
    }
    const ahead=forecast?sampleTimes(at,Math.min(until,forecast.points.at(-1).at)).map(t=>predicted(forecast,t)).filter(Boolean):[];
    for(const p of ahead)p.alt=Math.max(p.alt,(landformElevation(p.lon,p.lat)??0)/flightViewFeetToMetres+20);
    const marks=forecast?horizons.map((h,i)=>({minutes:h,...forecast.points[i+1]})).filter(m=>m.minutes<=minutes && m.at>at):[];
    for(const mark of marks)mark.actual=recorded(id,mark.at);
    return {forecast,actual,ahead,marks};
  }
  // For each horizon, the newest forecast already due: how far it was from where the aircraft turned out to be.
  function outcomes(id,at,from=latest){
    return horizons.map((minutes,i)=>{
      const rows=from.get(id);
      for(let m=Math.floor((at-leads[i+1])/60);rows && m>=0 && at-(m*60+leads[i+1])<120;m--){
        const row=rows.get(m);
        if(!row)continue;
        const due=prepared(id,row).points[i+1],truth=recorded(id,due.at);
        if(truth)return {minutes,due:due.at,nm:metresApart(due,truth)/NM};
      }
      return {minutes,nm:null};
    });
  }

  function size(panel){
    const width=panel.clientWidth,height=panel.clientHeight;
    if(width<2 || height<2)return null;
    const ratio=Math.min(1.75,window.parent.devicePixelRatio||1,1600/width);
    const w=Math.round(width*ratio),h=Math.round(height*ratio);
    if(panel.width!==w)panel.width=w;
    if(panel.height!==h)panel.height=h;
    const pen=panel.getContext('2d');
    pen.setTransform(w/width,0,0,h/height,0,0);
    return {pen,width,height,ratio};
  }
  function label(c,text,x,y,color,align='left'){
    c.font='500 11px '+MONO;c.textBaseline='middle';c.textAlign=align;c.lineJoin='round';
    c.strokeStyle='#11131cd9';c.lineWidth=3.5;c.strokeText(text,x,y);c.fillStyle=color;c.fillText(text,x,y);
  }

  // ---- Cockpit and chase -------------------------------------------------------------------------------------
  // A path in the air: a translucent road near the aircraft that narrows to a line in the distance.
  function paintRoad(c,camera,samples,at,color,half,drop){
    if(samples.length<2)return;
    const rails=samples.map((p,i)=>{
      const a=samples[Math.max(0,i-1)],b=samples[Math.min(samples.length-1,i+1)],cos=Math.cos(p.lat*radians);
      let e=(b.lon-a.lon)*cos,n=b.lat-a.lat;const l=Math.hypot(e,n)||1;e/=l;n/=l;
      const dx=n*half/(flightViewMetresPerDegree*cos),dy=-e*half/flightViewMetresPerDegree,alt=p.alt-drop/flightViewFeetToMetres;
      const mid=camera.project(p.lon,p.lat,alt);
      const scene=mid && (camera.scenePoint?.(mid.x,mid.y)??mid);
      return {at:p.at,mid,l:camera.project(p.lon-dx,p.lat-dy,alt),r:camera.project(p.lon+dx,p.lat+dy,alt),
        hidden:Boolean(mid && flightViewTerrainOccluded(scene.x,scene.y,mid.z))};
    });
    c.save();c.lineJoin=c.lineCap='round';
    // First a dark edge so both colours read over bright scenery, then the road itself, far to near.
    for(const edge of [true,false])for(let i=rails.length-1;i>0;i--){
      const a=rails[i-1],b=rails[i];
      if(!a.l||!a.r||!b.l||!b.r)continue;
      const near=clamp((b.at-at)/3,0,1)*(a.hidden||b.hidden?.18:1),wide=Math.hypot(b.l.x-b.r.x,b.l.y-b.r.y);
      if(!edge){
        c.globalAlpha=near*(color===INK?.42:.36);c.fillStyle=color;
        c.beginPath();c.moveTo(a.l.x,a.l.y);c.lineTo(b.l.x,b.l.y);c.lineTo(b.r.x,b.r.y);c.lineTo(a.r.x,a.r.y);c.closePath();c.fill();
      }
      c.beginPath();
      if(wide<6){c.moveTo(a.mid.x,a.mid.y);c.lineTo(b.mid.x,b.mid.y);}
      else{c.moveTo(a.l.x,a.l.y);c.lineTo(b.l.x,b.l.y);c.moveTo(a.r.x,a.r.y);c.lineTo(b.r.x,b.r.y);}
      c.globalAlpha=near*(edge?.4:1);c.strokeStyle=edge?NIGHT:color;c.lineWidth=(wide<6?2.6:2.2)+(edge?1.8:0);c.stroke();
    }
    c.restore();
  }
  // The older weights' path, for comparison: a dashed line, broken where the ground hides it.
  function paintDashes(c,camera,samples){
    c.save();c.lineJoin='round';
    for(const [color,width] of [[NIGHT,4.4],[OLD,2.6]]){
      c.beginPath();let pen=false;
      for(const p of samples){
        const q=camera.project(p.lon,p.lat,p.alt),scene=q && (camera.scenePoint?.(q.x,q.y)??q);
        if(!q || flightViewTerrainOccluded(scene.x,scene.y,q.z)){pen=false;continue;}
        if(pen)c.lineTo(q.x,q.y);else c.moveTo(q.x,q.y);
        pen=true;
      }
      c.setLineDash([9,7]);c.globalAlpha=color===NIGHT?.4:1;c.strokeStyle=color;c.lineWidth=width;c.stroke();
    }
    c.restore();
  }
  // The end of each path: where the aircraft was at the chosen horizon, and where the model put it.
  function paintEnds(c,camera,mark,old,compact){
    if(!mark)return;
    if(old){                                            // comparing: name the weights, and keep the labels apart
      const ends=[[mark.actual,INK,'actual'],[mark,PINK,'step 16,000'],[old,OLD,'step 2,000']]
        .map(([p,color,name])=>({p:p && camera.project(p.lon,p.lat,p.alt),color,name})).filter(e=>e.p).sort((a,b)=>a.p.y-b.p.y);
      let y=-Infinity;
      for(const {p,color,name} of ends){
        c.beginPath();c.arc(p.x,p.y,compact?3.5:5,0,7);c.fillStyle=color;c.fill();c.strokeStyle=NIGHT;c.lineWidth=1.5;c.stroke();
        y=Math.max(p.y,y+15);
        if(!compact)label(c,name,p.x+11,y,color);
      }
      return;
    }
    const said=camera.project(mark.lon,mark.lat,mark.alt),was=mark.actual && camera.project(mark.actual.lon,mark.actual.lat,mark.actual.alt);
    const right=!was || !said || said.x>=was.x;
    for(const [p,color,name,side] of [[was,INK,'actual',!right],[said,PINK,'predicted',right]]){
      if(!p)continue;
      c.beginPath();c.arc(p.x,p.y,compact?3.5:5,0,7);c.fillStyle=color;c.fill();c.strokeStyle=NIGHT;c.lineWidth=1.5;c.stroke();
      if(!compact)label(c,mark.minutes+' min '+name,p.x+(side?11:-11),p.y,color,side?'left':'right');
    }
  }
  const layers={cockpit:{canvas:document.createElement('canvas')},chase:{canvas:document.createElement('canvas')}};
  function paintFlight(panel,mode,fix,regional,drawn,compared,look,waiting,poseTime){
    const frame=size(panel);
    if(!frame)return;
    const {pen,width,height,ratio}=frame;
    const camera=makeFlightViewCamera(fix,mode,width,height,poseTime,waiting,false,look);
    camera.renderBuffers=layers[mode];
    const display=flightDisplayCamera(camera);
    display.groundLabels=false;
    sceneLight=cityLight(Math.floor(time/60)*60,camera.lon,camera.lat);
    pen.save();pen.beginPath();pen.rect(0,0,width,height);pen.clip();
    pen.save();
    if(camera.roll){pen.translate(width/2,height/2);pen.rotate(-camera.roll*radians);pen.translate(-camera.width/2,-camera.height/2);}
    paintFlightViewScenery(pen,camera,camera.width,camera.height,null,ratio);
    pen.restore();
    const half=mode==='chase'?Math.min(16,camera.frame.span*.3):12,drop=mode==='chase'?2:9;
    paintRoad(pen,display,drawn.actual.filter(p=>!p.point.segment.kind),time,INK,half,drop);
    paintRoad(pen,display,drawn.ahead,time,PINK,half,drop);
    if(compared)paintDashes(pen,display,compared.ahead);
    paintEnds(pen,display,drawn.marks.at(-1),compared?.marks.at(-1),width<520);
    const names=showLabels;showLabels=false;           // other callsigns would cover the paths
    pen.save();paintFlightViewTraffic(pen,display,width,height,fix,regional,mode,[],null);pen.restore();
    showLabels=names;
    if(mode==='cockpit')paintWindshield(pen,width,height,camera.frame.aircraftClass==='Helicopter');
    pen.restore();
  }

  // ---- Top down ----------------------------------------------------------------------------------------------
  const runways=Object.values(layouts.airports).flatMap(field=>field.features.filter(f=>f.kind==='runway').map(f=>f.geometry));
  const taxiways=Object.values(layouts.airports).flatMap(field=>field.features.filter(f=>f.kind!=='runway' && f.geometry.type==='Polygon').map(f=>f.geometry));
  function shapes(list){
    const path=new Path2D();
    for(const g of list)for(const ring of g.type==='Polygon'?g.coordinates:g.type==='MultiPolygon'?g.coordinates.flat():[]){
      ring.forEach(([lon,lat],i)=>i?path.lineTo(lon,-merc(lat)):path.moveTo(lon,-merc(lat)));path.closePath();
    }
    return path;
  }
  const runwayShape=shapes(runways),pavementShape=shapes(taxiways);
  const labelled=['SFO','OAK','SJC','NUQ','PAO','SQL','HWD','LVK','CCR','STS','APC','HAF','RHV','DVO','SUU'];
  const spine=points=>{const path=new Path2D();points.forEach((p,i)=>i?path.lineTo(p.x,p.y):path.moveTo(p.x,p.y));return path;};
  let mapHits=[],mapFrame=null;
  function paintMap(panel,fix,regional,drawn,compared,view,minutes,due){
    const frame=size(panel);
    if(!frame)return;
    const {pen:c,width,height}=frame;
    const lat0=view.lat??fix.lat,lon0=view.lon??fix.lon,degree=1/60/Math.cos(lat0*radians);
    // Pixels per degree of longitude, for a view this many nautical miles from its centre to its nearest edge.
    const k=Math.min(width,height)/2/(view.radiusNm*degree);
    const cx=lon0,cy=merc(lat0);
    const xy=(lon,lat)=>({x:width/2+(lon-cx)*k,y:height/2-(merc(lat)-cy)*k});
    mapFrame={k,cx,cy,width,height};
    c.fillStyle=NIGHT;c.fillRect(0,0,width,height);
    const pair=(lon,lat)=>{const p=xy(lon,lat);return [p.x,p.y];};
    centerX=cx;centerY=cy;paintFollowGeography(c,width,height,pair,k);
    for(const land of landPaths){
      const [x,y]=pair(land.lon,land.lat);
      if(x+k*land.left>width || x+k*land.right<0 || y+k*land.top>height || y+k*land.bottom<0)continue;
      c.save();c.translate(x,y);c.scale(k,k);c.fillStyle='#1d2130';c.fill(land.path,'evenodd');
      c.strokeStyle='#4a5168';c.lineWidth=1/k;c.stroke(land.coast);c.restore();
    }
    // Hills, from the same shaded relief as the original map.
    {const [w,s,e,n]=geo.bbox,[x0,y0]=pair(w,n),[x1,y1]=pair(e,s);
      c.save();c.globalCompositeOperation='soft-light';c.globalAlpha=.55;c.drawImage(terrain,x0,y0,x1-x0,y1-y0);c.restore();}
    c.save();c.translate(width/2-cx*k,height/2+cy*k);c.scale(k,k);
    if(k>2500){c.fillStyle='#2a2f40';c.fill(pavementShape);}
    c.fillStyle='#8b92a8';c.fill(runwayShape);c.strokeStyle='#8b92a8';c.lineWidth=1.4/k;c.stroke(runwayShape);c.restore();
    // Range rings around the aircraft.
    const here=xy(fix.lon,fix.lat),ring=[1,2,5,10,20,50].find(nm=>nm*degree*k>70)??50;
    c.strokeStyle='#a2a8bc55';c.lineWidth=1;c.setLineDash([2,5]);
    for(let i=1;i<=3;i++){c.beginPath();c.arc(here.x,here.y,i*ring*degree*k,0,7);c.stroke();}
    c.setLineDash([]);
    for(let i=1;i<=3;i++){const y=here.y+i*ring*degree*k;if(y<height-8)label(c,i*ring+' nm',here.x,y,SOFT,'center');}
    for(const id of labelled){
      const field=airports.get(id);if(!field)continue;
      const p=xy(field.lon,field.lat);
      if((labelled.indexOf(id)>2 && k<700) || p.x<10 || p.y<10 || p.x>width-30 || p.y>height-10)continue;
      label(c,id,p.x+8,p.y-9,labelled.indexOf(id)<3?INK:SOFT);
    }
    // Everyone else, with each one's predicted path at the chosen horizon.
    mapHits=[];
    const others=[...regional.values()].filter(p=>p.segment.id!==fix.segment.id && !p.segment.kind && p.status!=='lastSeen');
    c.lineJoin=c.lineCap='round';
    for(const p of others){
      const q=xy(p.lon,p.lat);
      if(q.x<-20 || q.y<-20 || q.x>width+20 || q.y>height+20)continue;
      const row=forecastAt(p.segment.id,time);
      if(row){
        const line=[];
        for(let t=time;t<=Math.min(time+minutes*60,row.points.at(-1).at);t+=15){const s=predicted(row,t);if(s)line.push(xy(s.lon,s.lat));}
        c.globalAlpha=.32;c.strokeStyle=PINK;c.lineWidth=1.2;c.stroke(spine(line));c.globalAlpha=1;
      }
      glyph(c,q,p.bearing,4.6,SOFT);
      mapHits.push({id:p.segment.id,...q});
    }
    // Where the aircraft has been, where it went, and where the model said it would go.
    const trail=[];
    for(let t=Math.max(0,time-180);t<=time;t+=6){const s=recorded(fix.segment.id,t);if(s)trail.push(xy(s.lon,s.lat));else trail.length=0;}
    trail.push(here);
    c.globalAlpha=.45;c.strokeStyle=INK;c.lineWidth=1.5;c.setLineDash([2,4]);c.stroke(spine(trail));c.setLineDash([]);c.globalAlpha=1;
    const line=(samples,color,w)=>{
      if(samples.length<2)return;
      const path=spine(samples.map(p=>xy(p.lon,p.lat)));
      c.strokeStyle=NIGHT;c.lineWidth=w+3;c.stroke(path);c.strokeStyle=color;c.lineWidth=w;c.stroke(path);
    };
    line(drawn.actual,INK,2.4);line(drawn.ahead,PINK,2.4);
    const last=drawn.marks.at(-1),old=compared?.marks.at(-1);
    if(compared && compared.ahead.length>1){
      c.setLineDash([7,5]);c.strokeStyle=OLD;c.lineWidth=2.2;c.stroke(spine(compared.ahead.map(p=>xy(p.lon,p.lat))));c.setLineDash([]);
    }
    for(const mark of drawn.marks){
      const p=xy(mark.lon,mark.lat),q=mark.actual && xy(mark.actual.lon,mark.actual.lat);
      if(q && mark===last){
        c.strokeStyle=SOFT;c.lineWidth=1.2;c.setLineDash([3,3]);c.beginPath();c.moveTo(p.x,p.y);c.lineTo(q.x,q.y);c.stroke();c.setLineDash([]);
      }
      for(const [at,color] of [[q,INK],[p,PINK]])if(at){
        c.beginPath();c.arc(at.x,at.y,mark===last?4.5:3,0,7);c.fillStyle=color;c.fill();c.strokeStyle=NIGHT;c.lineWidth=1.5;c.stroke();
      }
    }
    if(last && width>=300){
      // In a small view while comparing, the colours name the weights and the labels only give the miss.
      const small=old && width<520,room=small?80:old?190:150;
      const tag=(mark,name)=>small?(mark.actual?(metresApart(mark,mark.actual)/NM).toFixed(1)+' nm':'')
        :name+(mark.actual?' · '+(metresApart(mark,mark.actual)/NM).toFixed(1)+' nm off':'');
      const p=xy(last.lon,last.lat),side=q=>(q.x>=here.x || q.y<55 || q.x<room) && q.x<width-room;
      label(c,tag(last,old?'step 16,000':last.minutes+' min'),p.x+(side(p)?10:-10),p.y,PINK,side(p)?'left':'right');
      if(old){
        const o=xy(old.lon,old.lat),close=Math.abs(o.y-p.y)<15 && Math.abs(o.x-p.x)<room;
        label(c,tag(old,'step 2,000'),o.x+(side(o)?10:-10),close?p.y+(o.y<p.y?-15:15):o.y,OLD,side(o)?'left':'right');
      }
    }
    if(old){const o=xy(old.lon,old.lat);c.beginPath();c.arc(o.x,o.y,4.5,0,7);c.fillStyle=OLD;c.fill();c.strokeStyle=NIGHT;c.lineWidth=1.5;c.stroke();}
    // The forecast that is due now: where the model said this aircraft would be at this moment.
    if(due){
      const p=xy(due.lon,due.lat),color=due.nm<=due.within?GOOD:MISS;
      c.strokeStyle=color;c.lineWidth=2;c.beginPath();c.moveTo(p.x,p.y);c.lineTo(here.x,here.y);c.stroke();
      c.beginPath();c.arc(p.x,p.y,6,0,7);c.fillStyle=NIGHT;c.fill();c.stroke();
    }
    glyph(c,here,fix.bearing,8.5,INK);
    mapHits.push({id:fix.segment.id,...here});
  }
  function glyph(c,p,bearing,r,color){
    c.save();c.translate(p.x,p.y);c.rotate((bearing||0)*radians);
    c.beginPath();c.moveTo(0,-r*1.25);c.lineTo(r*.85,r);c.lineTo(0,r*.5);c.lineTo(-r*.85,r);c.closePath();
    c.fillStyle=color;c.fill();c.strokeStyle=NIGHT;c.lineWidth=1.5;c.stroke();c.restore();
  }

  // ---- What the page calls -----------------------------------------------------------------------------------
  let focus='',fitted=0;
  function select(id){
    focus=selected=id;fitted=0;resetSelectionSource(id);aircraftFollow=null;
  }
  function currentFix(){
    const p=selectedFlightAt(time,trafficPositionsAt(time,false,focus).get(focus));
    if(p)return {fix:p,waiting:p.status==='lastSeen'};
    const {before,after}=adjacentFollowReports(focus,time);
    const known=followReportPoint(before||after);
    return known && {fix:known,waiting:true};
  }
  function describe(point){
    const route=flightRouteAt(point,time),frame=getAircraftProfile(point.segment,time);
    return {id:point.segment.id,callsign:identity(point).label,operator:identity(point).operator||'',aircraft:frame.name||point.segment.type||'',
      from:route.from?.code||'',to:route.to?.code||'',altitude:point.segment.kind?null:flightSceneAltitude(point,time),        // above sea level
      speed:point.speed,track:point.bearing};
  }
  function render({time:at,id,minutes,within,playing:running,compare,map,cockpit,chase,mapView,look}){
    time=clamp(at,0,recordingSeconds);
    if(id!==focus)select(id);
    const now=currentFix();
    if(!now)return null;
    const {fix,waiting}=now,regional=trafficPositionsAt(time,false);
    const reports=waiting?adjacentFollowReports(focus,time):null;
    const poseTime=waiting?(reports.before||reports.after)?.at??time:time;
    const drawn=waiting||fix.segment.kind?{forecast:null,actual:[],ahead:[],marks:[]}:paths(focus,time,minutes);
    const compared=compare && older && drawn.forecast?paths(focus,time,minutes,older):null;
    // Fit the paths, easing between forecasts while playing.
    const reach=clamp(1.2*Math.max(0,...[...drawn.actual,...drawn.ahead,...compared?.ahead??[]].map(p=>metresApart(fix,p)))/NM,2.5,90);
    fitted=running && fitted?fitted+(reach-fitted)*.04:reach;
    const radiusNm=mapView.radiusNm??fitted;
    // The newest forecast made `minutes` ago, read at this very moment. The model's furthest point is 14:50 ahead,
    // so at 15 minutes this is a forecast 14 to 15 minutes old.
    let due=null;
    if(!waiting && !fix.segment.kind){
      const old=latest.get(focus)?.get(Math.floor(time/60)-Math.min(minutes,14));
      const said=old && predicted(prepared(focus,old),time),truth=said && recorded(focus,time);
      if(truth)due={...said,nm:metresApart(said,truth)/NM,within};
    }
    if(map)paintMap(map,fix,regional,drawn,compared,{...mapView,radiusNm},minutes,due);
    if(cockpit)paintFlight(cockpit,'cockpit',fix,regional,drawn,compared,look.cockpit,waiting,poseTime);
    if(chase)paintFlight(chase,'chase',fix,regional,drawn,compared,look.chase,waiting,poseTime);
    const rate=fix.segment.kind?null:cockpitVerticalSpeed(fix.segment,time);
    return {...describe(fix),verticalRate:rate,waiting,ground:Boolean(fix.segment.kind),radiusNm,
      forecast:drawn.forecast && {made:drawn.forecast.at,ahead:drawn.marks.map(m=>({minutes:m.minutes,nm:m.actual?metresApart(m,m.actual)/NM:null}))},
      outcomes:outcomes(focus,time),older:compare && older?outcomes(focus,time,older):null,scenery:cityStructures.version,due:due && due.nm};
  }
  window.skywatchSim={
    render,loadOlder,horizons,duration:recordingSeconds,get scenery(){return cityStructures.version;},
    // Aircraft in the air now that the model has a forecast for, nearest to SFO first.
    flights(at){
      time=clamp(at,0,recordingSeconds);
      const field=airports.get('SFO');
      return [...trafficPositionsAt(time,false).values()].filter(p=>!p.segment.kind && p.status!=='lastSeen' && forecastAt(p.segment.id,time))
        .sort((a,b)=>metresApart(a,field)-metresApart(b,field)).map(describe);
    },
    pick(x,y,reach){
      const near=mapHits.map(p=>({id:p.id,d:Math.hypot(p.x-x,p.y-y)})).sort((a,b)=>a.d-b.d)[0];
      return near && near.d<=reach?near.id:null;
    },
    // Longitude and latitude under a point of the top-down view.
    unproject(x,y){
      const m=mapFrame;
      return {lon:m.cx+(x-m.width/2)/m.k,lat:Math.atan(Math.sinh((m.cy-(y-m.height/2)/m.k)*radians))/radians};
    },
  };
  window.parent.dispatchEvent(new window.parent.CustomEvent('skywatch-sim-ready'));
}
