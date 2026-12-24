// Layout vectors are stored in airport-local Mercator degrees so they can be
// reused through changes of map scale without losing pavement-level precision.
const airportDetailCache = new Map();

function paintDetail(c, fields, localDetail, {width:mapWidth=W, height:mapHeight=H, xy:project=xy}={}) {
  if (!(k > 1080) || !fields.length) return;
  const fade = (near, far) => {
    const t = Math.max(0, Math.min(1, (k - near) / (far - near)));
    return t * t * (3 - 2 * t);
  };
  const styles = {
    apron:    {fill:'#3b4243', edge:'#52605f', opacity:fade(2200, 5200), width:.5},
    taxiway:  {fill:'#535756', edge:'#71716a', opacity:fade(2650, 6000), width:.5},
    runway:   {fill:'#192326', edge:'#abc1bf', opacity:fade(1080, 3000), width:1},
    building: {fill:'#394447', edge:'#6b7b7d', opacity:fade(3800, 7300), width:.6},
    terminal: {fill:'#627378', edge:'#a3b6b8', opacity:fade(3000, 6000), width:.8}
  };

  function projectField(field) {
    const previous = airportDetailCache.get(field.id);
    if (previous) return previous;
    const layout = layouts.airports[field.id];
    const fieldMerc = merc(field.lat);
    const groups = Object.fromEntries(Object.keys(styles).map(key => [key, []]));
    const labels = [];
    const markings = new Path2D();

    function pathFor(lines, isPolygon) {
      const path = new Path2D();
      let west = Infinity, north = Infinity, east = -Infinity, south = -Infinity;
      for (const line of lines) {
        for (let i = 0; i < line.length; i++) {
          const x = line[i][0] - field.lon;
          const y = fieldMerc - merc(line[i][1]);
          west = Math.min(west,x); east = Math.max(east,x);
          north = Math.min(north,y); south = Math.max(south,y);
          if (i === 0) path.moveTo(x,y);
          else path.lineTo(x,y);
        }
        if (isPolygon) path.closePath();
      }
      return {path, bounds:[west,north,east,south]};
    }
    // Rectangular runway polygons and published centerlines both have a
    // recoverable long axis. Put the reciprocal designators by the proper
    // ends using course agreement, including local magnetic variation.
    function runwayEnds(lines, polygon, name) {
      const parts=name.split(/\s*[/–-]\s*/);
      if(parts.length!==2 || !parts.every(n=>/^\d{1,2}[LCRW]?$/i.test(n)))return false;
      const line=lines[0].map(([lon,lat])=>[lon-field.lon,fieldMerc-merc(lat)]);
      let ends;
      if(!polygon && line.length>=2) ends=[line[0],line.at(-1)];
      else if(polygon && line.length===5){
        const mids=line.slice(0,4).map((a,i)=>[(a[0]+line[i+1][0])/2,(a[1]+line[i+1][1])/2]);
        const first=Math.hypot(line[1][0]-line[0][0],line[1][1]-line[0][1]);
        const next=Math.hypot(line[2][0]-line[1][0],line[2][1]-line[1][1]);
        ends=first<next?[mids[0],mids[2]]:[mids[1],mids[3]];
      } else return false;
      const dx=ends[1][0]-ends[0][0],dy=ends[1][1]-ends[0][1];
      const bearing=(Math.atan2(dx,-dy)*180/Math.PI+360)%360;
      const separation=(a,b)=>Math.abs(((a-b+540)%360)-180);
      const a=separation(bearing,parseInt(parts[0],10)*10);
      const b=separation(bearing,parseInt(parts[1],10)*10);
      if(Math.min(a,b)>40)return false;
      if(a>b)parts.reverse();
      let angle=Math.atan2(dy,dx);
      if(angle>Math.PI/2)angle-=Math.PI;if(angle< -Math.PI/2)angle+=Math.PI;
      const span=Math.hypot(dx,dy);
      for(let i=0;i<2;i++)labels.push({kind:'runway',name:parts[i],x:ends[i][0],y:ends[i][1],
        angle,ux:(i?1:-1)*dx/span,uy:(i?1:-1)*dy/span,span});
      return true;
    }
    for (const f of layout?.features || []) {
      if (!groups[f.kind]) continue;
      const g = f.geometry, isPolygon = g.type.endsWith('Polygon');
      const lines = g.type === 'Polygon' ? g.coordinates :
        g.type === 'MultiPolygon' ? g.coordinates.flat() :
        g.type === 'LineString' ? [g.coordinates] : g.coordinates;
      groups[f.kind].push({...pathFor(lines,isPolygon), isPolygon, closed:f.status === 'closed'});
      if (!f.label || !f.name || f.status === 'closed') continue;
      const name = f.name.trim();
      if (!name || name.length > 38 || /^(?:UNK|UNKNOWN|N\/A)$/i.test(name)) continue;
      if (f.kind==='runway' && runwayEnds(lines,isPolygon,name))continue;
      if (f.kind === 'terminal' ||
          (f.kind === 'runway' && /^\d{1,2}[LCRW]?(?:\s*[/–-]\s*\d{1,2}[LCRW]?)?$/i.test(name)) ||
          (f.kind === 'taxiway' && /^[A-Z]{1,2}\d{0,2}$/.test(name))) {
        labels.push({kind:f.kind, name, x:f.label[0]-field.lon, y:fieldMerc-merc(f.label[1])});
      }
    }
    for (const rwy of field.runways || []) {
      for (let i=0; i<rwy.length; i++) {
        const x = rwy[i][0]-field.lon, y = fieldMerc-merc(rwy[i][1]);
        if (i === 0) markings.moveTo(x,y);
        else markings.lineTo(x,y);
      }
    }
    const entry = {groups, labels, markings};
    airportDetailCache.set(field.id, entry);
    return entry;
  }

  const visible = fields.map(field => {
    const [cx,cy] = project(field.lon,field.lat);
    return {field,cx,cy,entry:projectField(field)};
  });
  const hasSFO=fields.some(field=>field.id==='SFO');
  if(hasSFO)paintSFOLandside(c,project,k);
  const candidates = [];
  c.save();
  c.lineCap='round'; c.lineJoin='round';
  for (const {field,cx,cy,entry} of visible) {
    orbitAirfields.push({field,entry,styles});
    const xmin=(-cx-5)/k, ymin=(-cy-5)/k, xmax=(mapWidth-cx+5)/k, ymax=(mapHeight-cy+5)/k;
    c.save(); c.translate(cx,cy); c.scale(k,k);
    for (const [kind, style] of Object.entries(styles)) {
      if (style.opacity < .01 || (!showBuildings && (kind==='building' || kind==='terminal'))) continue;
      for (const f of entry.groups[kind]) {
        const [x0,y0,x1,y1]=f.bounds;
        if (x1<xmin || y1<ymin || x0>xmax || y0>ymax) continue;
        c.globalAlpha=style.opacity*(f.closed ? .38 : 1);
        c.fillStyle=style.fill; c.strokeStyle=style.edge;
        if (f.isPolygon) {
          c.fill(f.path,'evenodd');
          c.lineWidth=style.width/k; c.stroke(f.path);
        } else {
          const width = kind === 'runway' ? 2.0+fade(2200,19000)*3.4 :
            kind === 'taxiway' ? 1.0+fade(5200,31000)*1.5 : 1.1;
          c.lineWidth=width/k; c.stroke(f.path);
          if (kind==='runway') {
            c.strokeStyle=style.fill; c.lineWidth=(width*.62)/k; c.stroke(f.path);
          }
        }
      }
    }
    if (k>6000) {
      c.globalAlpha=fade(4600,10500)*.78;
      c.strokeStyle='#e4efea'; c.lineWidth=.85/k;
      c.setLineDash([5/k,6/k]); c.stroke(entry.markings);
    }
    c.restore();
    for (const label of entry.labels) {
      if(label.kind==='terminal' && !showBuildings) continue;
      const x = cx+label.x*k, y = cy+label.y*k;
      if (x >= 0 && x <= mapWidth && y >= 0 && y <= mapHeight) candidates.push({...label,x,y,id:field.id});
    }
  }

  if(hasSFO) {
    const frame={width:mapWidth,height:mapHeight,xy:project};
    if(showBuildings)paintSFOOverheadRoofs(c,frame,k);
    paintSFOApron(c,frame,k);
  }
  const rank = {runway:0,terminal:1,taxiway:2};
  candidates.sort((a,b)=>rank[a.kind]-rank[b.kind] ||
    Number(b.id===airport.id)-Number(a.id===airport.id) || (b.span||0)-(a.span||0) ||
    a.name.length-b.name.length || a.name.localeCompare(b.name));
  const used=[[0,0,mapWidth<540?152:210,mapWidth<540?68:80],[mapWidth-60,mapHeight*.5-85,mapWidth,mapHeight*.5+85],[0,mapHeight-40,140,mapHeight]];
  const seen=new Set();
  c.textBaseline='middle';c.textAlign='center';
  for(const l of candidates){
    const {kind,id}=l;
    const key=id+'/'+kind+'/'+l.name;
    if(seen.has(key))continue;
    const start=kind==='terminal'?(localDetail?6500:7700):
      kind==='runway'?4900:(l.name.length===1?15000:23800);
    const opacity=fade(start,start*1.35);
    if(opacity<.18 || (l.span && l.span*k<74))continue;
    let name=l.name;
    if(kind==='terminal' && k<17500)name=name.replace(/^Terminal (\d+|[A-Z])$/i,'T$1').replace(/^International Terminal$/i,'Intl. terminal');
    c.font=kind==='runway'?'600 10px ui-monospace,monospace':
      kind==='taxiway'?'500 9px ui-monospace,monospace':'500 11px system-ui,sans-serif';
    const w=c.measureText(name).width,h=12,angle=l.angle||0;
    const bw=(Math.abs(w*Math.cos(angle))+Math.abs(h*Math.sin(angle)))/2+3;
    const bh=(Math.abs(w*Math.sin(angle))+Math.abs(h*Math.cos(angle)))/2+2;
    const offset=l.span?w*.5+6:0;
    const cx=l.x+(l.ux||0)*offset,cy=l.y+(l.uy||0)*offset;
    const rect=[cx-bw,cy-bh,cx+bw,cy+bh];
    if(rect[0]<2||rect[1]<2||rect[2]>mapWidth-2||rect[3]>mapHeight-2)continue;
    if(used.some(r=>rect[0]<r[2]+2&&rect[2]>r[0]-2&&rect[1]<r[3]+1&&rect[3]>r[1]-1))continue;
    used.push(rect);seen.add(key);
    c.save();c.translate(cx,cy);c.rotate(angle);c.globalAlpha=opacity;
    c.lineJoin='round';c.strokeStyle='#1e1e1f';c.lineWidth=3.2;
    c.strokeText(name,0,0);
    c.fillStyle=kind==='taxiway'?'#bcb8ac':kind==='runway'?'#dededb':'#c9cac7';
    c.fillText(name,0,0);c.restore();
  }
  c.restore();
}
