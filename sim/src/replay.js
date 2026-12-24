/* @include decode-flights.js */
(async () => {
  const root = document.getElementById('bay-flight-replay');
  const $ = id => root.querySelector('#bf-' + id);
  try {
    const data = JSON.parse($('payload').textContent);
    const query=new URLSearchParams(window.location.search);
    // Skywatch Sim draws with this engine from its own page (skywatch-engine.js); opened alone, go there.
    const simMode=Boolean(data.sim) && window.parent!==window;
    if(data.sim && !simMode){window.location.replace('./');return;}
    const promoMap=query.get('promo')==='1' && window.parent!==window;
    if(promoMap)document.documentElement.setAttribute('data-promo-map','');
    const iadActive=(query.get('airport') || (query.has('recording')?'':window.openai?.widgetState?.modelContent?.airport) || '').toUpperCase()==='IAD';
    const fogActive=!iadActive && query.get('recording')==='fog';
    const denseActive=fogActive && query.get('severity')==='dense';
    const fogRecording=denseActive?data.dense:data.fog;
    const recordingSeconds=fogActive?fogRecording.weather.duration:10800;
    const lastMinute=recordingSeconds/60;
    const replayRates=fogActive?[1,5,10,30,60,120,300]:[1,5,10,30,60,120];
    const localZone=iadActive?'EST':'PST';
    const localTimeZone=iadActive?'America/New_York':'America/Los_Angeles';
    /* @include iad-recording.js */
    function decompress(base64) {
      const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(base64) : Uint8Array.from(atob(base64), char => char.charCodeAt(0));
      const compressed = new Response(bytes);
      return new Response(compressed.body.pipeThrough(new DecompressionStream('gzip')));
    }
    async function unpack(base64, binary = false) {
      const response = decompress(base64);
      return binary ? decodeFlightBytes(new Uint8Array(await response.arrayBuffer())) : response.json();
    }
    if(fogActive)data.clouds=fogRecording.weather.frames;
    function loadImage(src) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Map image failed to load'));
        img.src = src;
      });
    }
    const [trafficSource, geo, weather, terrain, cloudImages, bayGround, layouts, relief, buildings, sfoRoofImage, cityRoads, followArchive, cityBuildingParts, reliefDetail, iadLayout, iadImages, iadGeography] = await Promise.all([
      iadActive?unpack(data.iad.traffic):fogActive?unpack(fogRecording.traffic):unpack(data.flights, data.compact), unpack(data.geo), iadActive || fogActive?{stations:{}}:unpack(data.weather),
      loadImage(iadActive?data.iad.terrain:data.terrain), Promise.all(data.clouds.map(frame => loadImage(frame.img))), iadActive || fogActive?[]:unpack(data.ground), unpack(data.layouts),
      unpack(iadActive?data.iad.relief:data.relief), unpack(data.buildings), loadImage(data.sfoRoof.image), unpack(iadActive?data.iad.roads:data.cityRoads), iadActive || fogActive?{tracks:{}}:unpack(data.followTraces),
      unpack(data.cityBuildingParts), unpack(iadActive?data.iad.reliefDetail:data.reliefDetail),
      iadActive?unpack(data.iad.layout):null, iadActive?Promise.all(data.iad.imagery.map(layer=>loadImage(layer.img))):[],
      iadActive?unpack(data.iad.geography):null
    ]);
    const localTraffic=iadActive || fogActive ? unpackLocalRecording(trafficSource,iadActive?iadField:{
      id:'SFO',name:'San Francisco International',elevation:data.fieldElevations.SFO}) : null;
    const tracks=localTraffic?localTraffic.tracks:trafficSource,groundTracks=localTraffic?localTraffic.groundTracks:bayGround;
    if(localTraffic){
      data.flightRoutes=localTraffic.routes;data.routeHistory={legs:{}};
      data.cityLight.epoch=trafficSource.startUTC;
    }
    if(iadActive){
      layouts.airports.IAD=iadMapLayout(iadLayout);
      weather.stations.IAD=localStation(data.iad.weather.reports,trafficSource.startUTC,'KIAD');
      data.fieldElevations.IAD=iadField.elevation;
    }
    if(fogActive)weather.stations=fogRecording.weather.stations;
    const canvas = $('map');
    const ctx = canvas.getContext('2d');
    const base = $('basemap');
    const back = base.getContext('2d',{alpha:false});
    const radians = Math.PI / 180;
    const merc = lat => Math.log(Math.tan(Math.PI / 4 + lat * radians / 2)) / radians;
    const airports = new Map([...geo.airports,iadField].map(a => [a.id, a]));
    if(iadActive){
      Object.assign(geo,iadGeography,{airports:[iadField]});
      data.sfRoadWidths=null;
    }
    const recordingAirports=new Set(geo.airports.map(field=>field.id));
    const airportMenu = $('airport');
    const hubs=['SFO','OAK','SJC'];
    const airportGroups=new Map([['Major airports',hubs.map(id=>airports.get(id))]]);
    airportGroups.set('Washington, DC area',[iadField]);
    for(const field of [...airports.values()].sort((a,b)=>a.county.localeCompare(b.county)||a.name.localeCompare(b.name))){
      if(hubs.includes(field.id) || field.id==='IAD')continue;
      const group=field.county+' County';
      if(!airportGroups.has(group))airportGroups.set(group,[]);
      airportGroups.get(group).push(field);
    }
    for(const [name,fields] of airportGroups){
      const group=document.createElement('optgroup');group.label=name;
      for(const field of fields){
        const name = hubs.includes(field.id) ? field.city : field.name;
        const option = new Option(field.id+' · '+name,field.id);
        option.title = field.name;
        group.append(option);
      }
      airportMenu.append(group);
    }
    let airport = iadActive?iadField:airports.get('SFO'), time = 0, speed = 60, view = iadActive?'surface':'core', satellite = !iadActive;
    let playing = false, handle, previousTick = 0, selected = '', hit = [], W, H, pixelRatio;
    let centerX, centerY, k, baseKey, wxKey, lastUiTime = -1, palette, paletteVersion = 0;
    let lastScenePose='',settleTimer=0,sceneryProbe=0,slowFrames=0,motionRatio=1,sceneryRatio;
    const colorByAlt = alt => alt < 5000 ? palette.low : alt < 15000 ? palette.mid : palette.high;
    let is3D=false, pitch=55, yaw=0, cam=null, showTrails=true, showLabels=true;
    let nightLights=false, nightIntensity=.45;
    let showTerrain=true, showBuildings=true, showRoads=true, showBridges=true, focusedGate='', sceneLight;
    const airfieldElevation = id => showTerrain ? data.fieldElevations[id] || 0 : 0;
    const flatXY = (lon,lat) => [W / 2 + (lon-centerX)*k, H / 2 - (merc(lat)-centerY)*k];
    const xy = (lon,lat) => cam ? cam.groundXY(lon,lat) : flatXY(lon,lat);
    const projectTrack=(lon,lat,alt)=>cam?cam.project(lon,lat,alt):flatXY(lon,lat);
    const inView = (x,y,margin=0) => x>=-margin && x<=W+margin && y>=-margin && y<=H+margin;
    const clamp = (v,min,max) => Math.min(max,Math.max(min,v));
    const startHour=fogActive?7:12;
    const meridiem=sec=>(startHour+Math.floor(sec/3600))%24>=12?'PM':'AM';
    const clock = sec => {
      const n = Math.floor(sec);
      return ((startHour+Math.floor(n/3600))%12 || 12) + ':' + String(Math.floor(n/60)%60).padStart(2,'0') + ':' + String(n%60).padStart(2,'0');
    };
    /* @include ground.js */
    /* @include follow-geography.js */
    /* @include map-base.js */
    /* @include landform.js */
    /* @include sfo-detail.js */
    /* @include sfo-apron.js */
    /* @include sfo-tower.js */
    /* @include sfo-masts.js */
    /* @include night-light.js */
    /* @include night-ground.js */
    /* @include city-light.js */
    /* @include bridge-index.js */
    /* @include bay-bridge.js */
    /* @include golden-gate.js */
    /* @include bridges.js */
    /* @include city-roads.js */
    /* @include sutro-tower.js */
    /* @include city-buildings.js */
    /* @include city-views.js */
    /* @include airport-flight.js */
    /* @include iad-structures.js */
    /* @include iad-lounges.js */
    /* @include iad-lounge-body.js */
    /* @include iad-planemate.js */
    /* @include iad-vehicle-mesh.js */
    /* @include iad-scene.js */
    /* @include building-volumes.js */
    /* @include peak-labels.js */
    /* @include weather-ui.js */
    /* @include fog-animation.js */
    /* @include fog-volume.js */
    /* @include fog-replay.js */
    /* @include fog-compare.js */
    /* @include promo-map.js */
    /* @include orbit-pivot.js */
    /* @include orbit-hit.js */
    /* @include orbit-gesture.js */
/* @include profile-symbols.js */
/* @include view3d.js */
/* @include detail-map.js */
    function refreshColors() {
      palette = {sea:'#0c171d',label:'#f4f4f2',panel:'#10191de8',
        low:'#f4f4f2',mid:'#c8d8e7',high:'#94accc',selected:'#8cf0c4'};
      for (const key of ['sea','label','panel']) root.style.setProperty('--bf-'+key,palette[key]);
      for (const key of ['low','mid','high']) $(key).style.background = palette[key];
      paletteVersion++;
    }
    function trafficColor(point) {
      if(promoMap)return promoTrafficColor(point);
      if (point.segment.id===selected) return palette.selected;
      return point.segment.kind ? groundColor(point) : colorByAlt(point.alt);
    }
    function size() {
      const width=canvas.clientWidth,height=canvas.clientHeight,ratio=Math.min(window.devicePixelRatio || 1,2);
      if(W===width && H===height && pixelRatio===ratio)return;
      W=width; H=height; pixelRatio=ratio;
      canvas.width = Math.round(W*pixelRatio);
      canvas.height = Math.round(H*pixelRatio);
      baseKey = '';
      draw();
    }
    function camera() {
      if(applyAirportFlightCamera())return;
      if(view==='surface'){airportCamera();if(iadActive)centerIadLounge();return;}
      const city=cityViews.get(view);
      if(city){
        centerX=city.lon+panX;centerY=merc(city.lat)+panY;
        baseScale=Math.min(W/city.span,H/(city.span*.66));k=baseScale*zoom;return;
      }
      const p = view==='airport' ? [airport.lon,airport.lat,.46,.53] :
        view==='region' ? [-122.44,37.95,2.48,2.84] : [-122.23,37.69,.99,1.35];
      centerX=p[0]+panX; centerY=merc(p[1])+panY; baseScale=Math.min(W/p[2],H/p[3]); k=baseScale*zoom;
    }
    function setOrientation(tilt,rotation,render=true){
      if(render)cancelAirportFlight();
      pitch=clamp(Number.isFinite(tilt)?tilt:55,0,90);yaw=((rotation+180)%360+360)%360-180;
      $('pitch').value=Math.round(pitch);$('yaw').value=Math.round(yaw);
      $('pitch-out').textContent=Math.round(pitch)+'°';$('yaw-out').textContent=Math.round(yaw)+'°';
      $('pitch-read').textContent=is3D?(pitch===90?'90° · ground level':Math.round(pitch)+'° tilt'):(yaw===0?'North up':'Bearing '+Math.round((yaw+360)%360)+'°');
      const bearing = yaw * radians;
      const northAngle = Math.atan2(-Math.sin(bearing), Math.cos(bearing) * Math.cos((is3D ? pitch : 0) * radians));
      $('compass-needle').setAttribute('transform', 'rotate(' + northAngle / radians + ' 14 14)');
      if(render)draw();
    }
    function setDimension(value,render=true){
      if(render){useFlightView('map');resetMapOrbit();cancelAirportFlight();}
      is3D=value; $('2d').setAttribute('aria-pressed',String(!value));$('3d').setAttribute('aria-pressed',String(value));
      $('orbit').hidden=false;$('tilt-control').hidden=!value;
      const physicalTwist='ongesturestart' in window || navigator.maxTouchPoints>1;
      $('gesture-help').textContent=(physicalTwist?'Hover over an object and twist two fingers to orbit it. ':'Hover over an object and Shift-drag or scroll sideways to orbit it. ')+(value?'Scroll vertically to tilt. ':'')+'Pinch to zoom.';
      setOrientation(pitch,yaw,render);
    }
    function mapReferenceFeet() {
      if (iadActive) return aircraftFollowReference(airfieldElevation('IAD'));
      if (view==='surface') return aircraftFollowReference(airportFlightReference(airfieldElevation(airport.id)));
      const place=cityViews.get(view);
      const ground=place && is3D && showTerrain ? landformElevation(place.lon,place.lat) : 0;
      return aircraftFollowReference(Math.max(0,ground || 0)/.3048);
    }
    function makeMapCamera(scale=k) {
      return is3D || yaw!==0 ? make3DView(W,H,scale,centerX,centerY,is3D?pitch:0,yaw,mapReferenceFeet()) : null;
    }
    // Keep the point beneath the fingers fixed as rotation and magnification change.
    function transformMapGesture(beforeX,beforeY,afterX,afterY,turn,ratio,tiltDelta,orbit) {
      cancelAirportFlight();
      if(!W || !H || !Number.isFinite(turn) || !Number.isFinite(ratio) || ratio<=0)return;
      const nextZoom=clamp(zoom*ratio,minZoom(),maxZoom());
      const tilt=is3D?clamp(pitch+tiltDelta,0,90):pitch;
      if(tilt===pitch && !turn && zoom===nextZoom && beforeX===afterX && beforeY===afterY)return;
      if(moveMapOrbit(orbit,afterX-beforeX,afterY-beforeY,Boolean(turn || tilt!==pitch))){
        setOrientation(tilt,yaw-turn,false);zoom=nextZoom;draw();return;
      }
      const offset=(camera,x,y,scale)=>camera?camera.groundDelta(x-W/2,y-camera.pivotY):[(x-W/2)/scale,(H/2-y)/scale];
      const start=offset(cam,beforeX,beforeY,k);
      setOrientation(tilt,yaw-turn,false);
      zoom=nextZoom;
      const nextScale=zoom*baseScale, end=offset(makeMapCamera(nextScale),afterX,afterY,nextScale);
      panX+=start[0]-end[0];panY+=start[1]-end[1];
      draw();
    }
    function panMap(dx,dy){
      if(iadActive)clearIadLounge();
      resetMapOrbit();cancelAirportFlight();stopAircraftFollow();
      const shift=cam?cam.groundDelta(dx,dy):[dx/k,-dy/k];panX-=shift[0];panY-=shift[1];
    }
    function bracket(points,t) {
      let left=0, right=points.length;
      while(left<right) {
        const mid=(left+right)>>>1;
        if(points[mid][0]<=t) left=mid+1; else right=mid;
      }
      return left-1;
    }
    const fleet = [];
    for(const [id,reg,type,callsigns,segments,category] of tracks) {
      for(const points of segments) {
        if (points.length) fleet.push({id,reg,type,callsigns,category,points,start:points[0][0],end:points.at(-1)[0]});
      }
    }
    const silhouette = new Path2D('M0 -7.7 Q1.2 -7.2 1.25 -5 L1.4 -1.2 6.8 2.25 6.7 3.55 1.25 2 .78 5.15 2.7 6.8 2.6 7.45 0 6.7 -2.6 7.45 -2.7 6.8 -.78 5.15 -1.25 2 -6.7 3.55 -6.8 2.25 -1.4 -1.2 -1.25 -5 Q-1.2 -7.2 0 -7.7 Z');
    if(fogActive && query.get('compare')==='clear'){
      const clear=denseActive?data['clear-wed']:data.clear;
      const [traffic,images]=await Promise.all([unpack(clear.traffic),Promise.all(clear.weather.frames.map(frame=>loadImage(frame.img)))]);
      const fogCases={
        original:{startUTC:data.fog.weather.startUTC},
        dense:{startUTC:data.dense.weather.startUTC,approach:{id:'a2e014',t:3622,callsign:'UAL858'}},
      };
      setupFogComparison({weather:clear.weather,traffic,images,motion:clear.motion,fogCases});
      return;
    }
    /* @include traffic-continuity.js */
    /* @include follow-recording.js */
    /* @include follow-camera.js */
    /* @include follow-controls.js */
    /* @include aircraft-registry.js */
    /* @include flight-operator.js */
    /* @include aircraft-catalog.js */
    /* @include rotorcraft-mesh.js */
    /* @include aircraft-mesh.js */
    /* @include map-aircraft.js */
    /* @include route-history.js */
    /* @include flight-routes.js */
    function drawTrail(p) {
      const span=p.segment.id===selected && !p.segment.kind?600:p.segment.kind?60:180, pts=p.segment.points, stop=time-span;
      let px=p.x,py=p.y,pt=time;
      ctx.strokeStyle=trafficColor(p); ctx.lineWidth=p.segment.id===selected ? 2.5 : 1.4;
      for(let i=p.i;i>=0 && pt>stop;i--){
        const obs=pts[i];
        if(cam && !cam.withinDepth(obs[2]/10000,obs[1]/10000))break;
        let [x,y]=projectTrack(obs[2]/10000,obs[1]/10000,displayTrafficAltitude(p.segment,obs[0],obs[3]));
        const f=obs[0]<stop ? (pt-stop)/(pt-obs[0]) : 1;
        x=px+(x-px)*f; y=py+(y-py)*f;
        ctx.globalAlpha=p.alpha*(selected && p.segment.id!==selected ? .55 : 1)*(.08+.76*clamp(1-(time-pt)/span,0,1));
        if(is3D && !p.segment.kind && p.segment.id!==selected)ctx.strokeStyle=colorByAlt(obs[3]);
        ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(x,y);ctx.stroke();
        px=x;py=y;pt=obs[0];
      }
      ctx.globalAlpha=1;
    }
    /* @include flight-inspector.js */
    /* @include detail-card.js */
    /* @include flight-view-camera.js */
    /* @include flight-air.js */
    /* @include flight-approach.js */
    /* @include flight-path-ribbon.js */
    /* @include flight-runway-paint.js */
    /* @include flight-view-fog.js */
    /* @include flight-terrain-wasm.js */
    /* @include flight-view-gpu.js */
    /* @include flight-view-structures.js */
    /* @include flight-view-city.js */
    /* @include flight-view-bridges.js */
    /* @include flight-view-airport-structures.js */
    /* @include flight-view-scenery.js */
    /* @include flight-view-iad-vehicles.js */
    /* @include flight-view-traffic.js */
    /* @include cockpit-readings.js */
    /* @include flight-hud.js */
    /* @include flight-deck.js */
    /* @include cockpit-display.js */
    /* @include flight-audio.js */
    /* @include flight-view.js */
    /* @include flight-look.js */
    /* @include aircraft-inspect.js */
    function trafficStems(list) {
      ctx.save();ctx.setLineDash([2,4]);ctx.lineWidth=1;
      for(const p of list){
        if(p.segment.kind || p.displayAlt<=0)continue;
        const [gx,gy]=cam.project(p.lon,p.lat,showTerrain ? (landformElevation(p.lon,p.lat) || 0)/.3048 : 0);
        if(gy-p.y<4)continue;
        ctx.strokeStyle=trafficColor(p);ctx.globalAlpha=p.alpha*(p.segment.id===selected?.85:.35);
        ctx.beginPath();ctx.moveTo(p.x,p.y+4);ctx.lineTo(gx,gy);ctx.stroke();
        ctx.fillStyle=trafficColor(p);ctx.beginPath();ctx.ellipse(gx,gy,2.5,1.5,0,0,2*Math.PI);ctx.fill();
      }
      ctx.restore();
    }
    function verticalRateAt(point){
      const pts=point.segment.points;
      const start=pts[Math.max(0,bracket(pts,time-45))];
      const age=time-start[0];
      return age>=15 && age<=90 ? 60*(point.alt-start[3])/age : 0;
    }
    function altitudeLabels(list){
      const air=list.filter(p=>!p.segment.kind && Number.isFinite(p.alt) && p.status!=='lastSeen');
      air.sort((a,b)=>Number(b.segment.id===selected)-Number(a.segment.id===selected)||b.alt-a.alt);
      ctx.save();ctx.font='600 10px Geist,system-ui,sans-serif';ctx.textBaseline='middle';ctx.textAlign='left';
      let labels=0;
      for(const p of air){
        if(labels>=(W<560?3:6))break;
        const rate=verticalRateAt(p), arrow=rate>150?' ↗':rate< -150?' ↘':'';
        const roundedFeet=Math.round(p.alt/10)*10 || 0;
        const altitude=roundedFeet.toLocaleString('en-US')+' ft'+arrow;
        if(paintTrafficTag(p,identity(p).label,altitude))labels++;
      }
      ctx.restore();
    }
    const activity=byMinute.map((segments,m)=>{
      const identifiers=new Set(),t=m*60;
      for(const seg of segments)if(!seg.kind && t>=seg.start && t<=seg.end)identifiers.add(seg.id);
      return identifiers.size;
    });
    /* @include traffic-picking.js */
    /* @include deck-instruments.js */
    setupTimeline(activity);
    function countBar(air,ground,vehicles,unknown){
      const values=[[palette.low,air,'airborne'],[groundColors.aircraft,ground,'ground aircraft'],[groundColors.vehicle,vehicles,vehicles===1?'vehicle':'vehicles']];
      if(unknown)values.push([groundColors.unknown,unknown,'unclassified']);
      const key=values.map(row=>row[1]).join('|');
      if($('count').dataset.counts===key)return;
      $('count').dataset.counts=key;
      updateTrafficStrip(values);
      $('count').replaceChildren(...values.map(([color,value,label])=>{
        const span=document.createElement('span'),dot=document.createElement('i'),num=document.createElement('b');
        dot.style.setProperty('--dot',color);num.textContent=value;span.append(dot,num,' '+label);return span;
      }));
    }
    // Aircraft and interactive labels keep their full display resolution. While
    // the camera moves, limit the scenery raster and measure the browser's next
    // frame before lowering its resolution further on a busy device.
    function sceneryResolution(pose){
      if(lastScenePose && lastScenePose!==pose){
        clearTimeout(settleTimer);
        settleTimer=setTimeout(()=>{
          settleTimer=0;cancelAnimationFrame(sceneryProbe);sceneryProbe=0;
          slowFrames=0;motionRatio=1;
          if(sceneryRatio!==pixelRatio)draw();
        },180);
        if(!sceneryProbe && motionRatio===1){
          const start=performance.now();
          sceneryProbe=requestAnimationFrame(()=>{
            sceneryProbe=0;
            slowFrames=performance.now()-start>26 ? slowFrames+1 : 0;
            if(slowFrames>=3)motionRatio=.75;
          });
        }
      }
      lastScenePose=pose;
      return settleTimer ? Math.min(pixelRatio,motionRatio) : pixelRatio;
    }
    function draw(){
      if(!W || !H) return;
      camera();
      applyAircraftFollowCamera();
      if(promoMap && aircraftFollow)framePromoApproach();
      if(flightViewMode!=='map'){
        if(aircraftFollowId() && !airportFlightIsActive()){
          const regional=trafficPositionsAt(time,false);
          const point=selectedFlightAt(time,regional.get(selected));
          hit=renderFlightView(point,regional);
          updateReplayPanels(point,regional,false,cloudFrameAt(time));
          return;
        }
        useFlightView('map');
      }
      applyMapOrbit();
      cam=makeMapCamera();
      const n=cloudFrameAt(time);
      const pose=[centerX,centerY,k,cam?.groundCenterY,is3D,is3D?pitch:0,yaw].join('|');
      sceneryRatio=promoMap?Math.min(1.5,pixelRatio):sceneryResolution(pose);
      const key=[W,H,view,airport.id,satellite && !fogActive?n:-1,iadActive && iadImageryOn,paletteVersion,pose,sceneryRatio,is3D&&showTerrain,showBuildings,showRoads,showBridges,nightLights,nightLights?nightIntensity:0,nightLights?0:Math.floor(time/60),focusedGate].join('|');
      const sceneChanged=key!==baseKey;
      if(promoMap)paintPromoMapBackground();
      else if(sceneChanged) {
        resetOrbitPicks();
        sceneLight=cityLight(Math.floor(time/60)*60,centerX,Math.atan(Math.sinh(centerY*radians))/radians);
        updateSunReadout(sceneLight);
        const width=Math.round(W*sceneryRatio),height=Math.round(H*sceneryRatio);
        if(base.width!==width)base.width=width;
        if(base.height!==height)base.height=height;
        back.setTransform(sceneryRatio,0,0,sceneryRatio,0,0);back.save();
        const scaleView=k<310?'region':k<1200?'core':'airport';
        const frame=cam?cam.source:{width:W,height:H,xy:flatXY};
        const fields=k<1000?[]:geo.airports.filter(field=>{
          const bbox=layouts.airports[field.id]?.bbox;if(!bbox)return false;
          const surface=is3D?cam.planeFrame(airfieldElevation(field.id),field.lat):frame;
          const [left,top]=surface.xy(bbox[0],bbox[3]),[right,bottom]=surface.xy(bbox[2],bbox[1]);
          return left<surface.width+25 && right>-25 && top<surface.height+25 && bottom>-25;
        });
        const paint=(context,mapFrame)=>{
          paintBase(context,mapFrame.width,mapFrame.height,mapFrame.xy,k,airport,satellite && !fogActive?cloudImages[n]:null,scaleView,palette,{hud:false,oblique:is3D});
        };
        if(cam){
          const surfaceFt=showTerrain && cam.pitch>75?(landformElevationAtMercator(centerX,centerY)??0)/.3048:0;
          cam.drawGround(back,sceneryRatio,paint,surfaceFt);
        }else paint(back,frame);
        if(is3D){
          if(showTerrain) paintLandform(back,cam,W,H,k);
          if(showRoads) paintCityRoads(back,cam,W,H,k,showTerrain);
          if(showBuildings) paintCityBuildings(back,cam,W,H,k);
          if(showBridges)paintBridges(back,cam,W,H,k);
          // The aerial survey extends beyond the runway and terminal footprints.
          if(iadActive && k>=1000)cam.drawPlane(back,sceneryRatio,paintIadGround,airfieldElevation('IAD'),iadField.lat);
          for(const field of fields) {
            cam.drawPlane(back,sceneryRatio,(context,mapFrame)=>paintDetail(context,[field],k>=6000,mapFrame),airfieldElevation(field.id),field.lat);
          }
          if(showBuildings && !iadActive) paintBuildingVolumes(back,cam,W,H,k);
          if(showTerrain) paintPeakLabels(back,cam,W,H,k);
          cam.drawGuide(back);
        }else {
          const roadNames=showRoads?paintCityRoads(back,cam,W,H,k,false):null;
          if(showBuildings)paintCityBuildings(back,cam,W,H,k);
          if(showBridges)paintBridges(back,cam,W,H,k);
          roadNames?.();
          const surface=(context,mapFrame)=>{if(iadActive)paintIadGround(context,mapFrame);paintDetail(context,fields,k>=6000,mapFrame);};
          if(cam)cam.drawPlane(back,sceneryRatio,surface);
          else surface(back,frame);
          paintGroundGuide(back,W,H,k,Math.atan(Math.sinh(centerY*radians))/radians);
        }
        if(iadActive)paintIadLandmarks(back);
        paintWaterLabels(back,cam,W,H,k);
        if(is3D)paintObliqueAirportCodes(back,cam,W,H,k);
        paintSFOTowerLabel(back,cam,W,H,k);
        paintSFOGateLabels(back,cam,W,H,k);
        paintSkylineNames(back,cam,W,H,k);
        back.restore();baseKey=key;
      }
      const cloudTime=promoMap?Math.max(data.clouds[n]?.sec??0,Math.floor(time/2)*2):time;
      if(drawFogAnimation)drawFogAnimation(n,cloudTime,{pose:pose+'|'+showTerrain+'|'+nightLights,ratio:sceneryRatio,width:W,height:H,visible:satellite,camera:cam,xy:flatXY,scale:k});
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.setTransform(pixelRatio,0,0,pixelRatio,0,0);
      if(promoMap){
        paintGroundGuide(ctx,W,H,k,Math.atan(Math.sinh(centerY*radians))/radians);
        paintPromoDestination();
      }
      const regionalPositions=trafficPositionsAt(time,false);
      const selectedPoint=selectedFlightAt(time,regionalPositions.get(selected));
      const visiblePositions=[...regionalPositions.values()];
      if(selectedPoint && selectedPoint!==regionalPositions.get(selected)){
        const i=visiblePositions.findIndex(p=>p.segment.id===selected);
        if(i<0)visiblePositions.push(selectedPoint);else visiblePositions[i]=selectedPoint;
      }
      hit=visiblePositions.filter(trafficFrameContains).sort((a,b)=>Number(a.segment.kind==='vehicle')-Number(b.segment.kind==='vehicle'));
      if(is3D){
        hit.sort((a,b)=>cam.depth(b.lon,b.lat,b.displayAlt)-cam.depth(a.lon,a.lat,a.displayAlt));
        trafficStems(hit);
      }
      let contextTrails=0;
      if(showTrails)for(const p of hit){
        if(promoMap && p.segment.id!==selected){
          if(paintPromoContextTrail(p) && inView(p.x,p.y))contextTrails++;
        }else drawTrail(p);
      }
      if(fogActive)drawFogApproachLabel();
      for(const p of hit) {
        const chosen=p.segment.id===selected;
        const profile=cam && cam.pitch>=82;
        const ground=Boolean(p.segment.kind);
        const frame=!ground || p.segment.kind==='aircraft'?getAircraftProfile(p.segment,time):null;
        ctx.save();ctx.translate(p.x,p.y);
        ctx.globalAlpha=p.alpha*(selected && !chosen?.65:1);
        const modeled=paintResolvedMapAircraft(p,frame);
        const normal=ground?clamp(.45+Math.log2(Math.max(k,250)/250)*.13,.45,1.14):clamp(.72+Math.log2(Math.max(k,250)/250)*.07,.72,1.18);
        let scale=ground && p.segment.kind==='aircraft' && p.speed===0 ? normal*.85 : normal;
        if(promoMap && !chosen){
          ctx.globalAlpha=p.alpha*(p.segment.kind==='vehicle'?1:ground?.8:.77);
          scale*=promoMapMode==='follow'?(ground?.68:.77):1;
        }
        if(!modeled){
          if(!profile && Number.isFinite(p.bearing))ctx.rotate((cam?cam.headingDegrees(p.bearing):p.bearing)*radians);
          ctx.scale(scale,scale);
          ctx.fillStyle=trafficColor(p);ctx.strokeStyle=palette.sea;ctx.lineWidth=1.4;
          const shape=p.segment.kind==='vehicle'?roundRectVehicle:p.segment.kind==='unknown'?unknownSymbol:mapAircraftSymbol(frame);
          if(profile){drawProfileSymbol(ctx,p.segment.kind,p.bearing,cam.yaw,frame?.family);}
          else if(frame?.family==='rotor' && !Number.isFinite(p.bearing)){ctx.stroke(rotorHubSymbol);ctx.fill(rotorHubSymbol);}
          else if(ground && p.bearing==null && p.segment.kind==='aircraft'){
            ctx.beginPath();ctx.arc(0,0,3.6,0,2*Math.PI);ctx.stroke();ctx.fill();
          }else{ctx.stroke(shape);ctx.fill(shape);}
          if(!profile && p.segment.kind==='vehicle'){ctx.fillStyle='#373546';ctx.fillRect(-2,-3.2,4,1.9);}
        }
        const ring=modeled?p.modelHit.size*.44:12;
        if(p.status==='lastSeen'){
          ctx.save();ctx.setLineDash([2,3]);ctx.beginPath();ctx.arc(0,0,modeled?ring+3:8.5,0,2*Math.PI);
          ctx.lineWidth=.8;ctx.strokeStyle=trafficColor(p);ctx.stroke();ctx.restore();
        }
        if(chosen){ctx.strokeStyle=palette.selected;ctx.lineWidth=1.2;ctx.beginPath();ctx.arc(0,-(p.modelHit?.lift??0),ring,0,2*Math.PI);ctx.stroke();}
        ctx.restore();
      }
      trafficPickBoxes.length=0;
      if(showLabels){
        const others = selected ? hit.filter(p=>p.segment.id!==selected) : hit;
        if(is3D)altitudeLabels(others);
        if(!promoMap){
          if(k>=2400)drawGroundLabels(others.filter(p=>!is3D||p.segment.kind));else drawGroundBadges(hit);
        }
        if(selected)drawSelectedLabel(hit.find(p=>p.segment.id===selected));
        if(promoMap)paintPromoContextLabels(others);
      }
      if(iadActive)drawIadLounges(ctx);
      if(!selectedPoint && aircraftFollowWaiting())drawMissingFollowMarker();
      if(promoMap){
        const visible=hit.filter(p=>inView(p.x,p.y));
        const count=kind=>visible.filter(p=>p.segment.kind===kind).length;
        const counts={airborneCount:count(undefined),surfaceAircraftCount:count('aircraft'),
          vehicleCount:count('vehicle'),trailCount:contextTrails};
        Object.assign(canvas.dataset,counts);
        return {regionalPositions,counts};
      }
      updateReplayPanels(selectedPoint,regionalPositions,sceneChanged,n);
    }
    function updateReplayPanels(selectedPoint,regionalPositions,sceneChanged,n){
      if(promoMap)return;
      if(fogActive)updateFogPanel(n);
      updateDetail(selectedPoint,regionalPositions);
      syncFollowControls(selectedPoint);
      syncAircraftInspection(selectedPoint);
      const second=Math.floor(time);
      if(lastUiTime!==second || sceneChanged){
        const visible=hit.filter(p=>inView(p.x,p.y));
        const count=kind=>visible.filter(p=>p.segment.kind===kind).length;
        countBar(count(undefined),count('aircraft'),count('vehicle'),count('unknown'));
        groundUI(visible);
        const scan=fogActive?(satellite?fogScanLabel(n):''):satellite && !iadActive?'GOES-18 · '+data.clouds[n].endPST.toLowerCase().replace('pst','PST')+' scan':'';
        if($('scan').textContent!==scan)$('scan').textContent=scan;
        const wxId=airport.id+'-'+Math.floor(second/60);
        if(wxKey!==wxId){updateAirfield(airport);updateWeather(airport,time);wxKey=wxId;}
      }
      if(lastUiTime!==second){
        $('clock').textContent=clock(second);
        $('clock-zone').textContent=meridiem(second)+' '+localZone;
        $('scrub').style.setProperty('--t',(100*second/recordingSeconds)+'%');
        $('activity-count').textContent=activity[Math.floor(second/60)]+' tracks';
        $('time').value=String(second);
        $('time').setAttribute('aria-valuetext',clock(second)+' '+meridiem(second)+' '+localZone);
        lastUiTime=second;
      }
    }
    function save(){
      const api=window.openai;
      if(api?.setWidgetState) api.setWidgetState({modelContent:{airport:airport.id,secondsAfterNoon:Math.round(time)},privateContent:{view,speed,satellite,showTerrain,showBuildings,showRoads,showBridges,nightLights,nightIntensity,is3D,pitch,yaw}}).catch(()=>{});
    }
    function restore(state){
      cancelAirportFlight();
      const m=state?.modelContent||{}, p=state?.privateContent||{};
      if(airports.has(m.airport) && (m.airport==='IAD')===iadActive) airport=airports.get(m.airport);
      if(Number.isFinite(m.secondsAfterNoon)) time=clamp(m.secondsAfterNoon,0,recordingSeconds);
      if(['core','region','airport','surface'].includes(p.view) || cityViews.has(p.view)) view=p.view;
      if(replayRates.includes(p.speed)) speed=p.speed;
      if(typeof p.satellite==='boolean') satellite=p.satellite;
      if(typeof p.showTerrain==='boolean')showTerrain=p.showTerrain;
      if(typeof p.showBuildings==='boolean')showBuildings=p.showBuildings;
      if(typeof p.showBridges==='boolean')showBridges=p.showBridges;
      $('bridges').checked=showBridges;
      if(typeof p.showRoads==='boolean')showRoads=p.showRoads;
      if(typeof p.nightLights==='boolean')nightLights=p.nightLights;
      if(Number.isFinite(p.nightIntensity))nightIntensity=clamp(p.nightIntensity,0,1);
      setDimension(typeof p.is3D==='boolean'?p.is3D:is3D,false);
      setOrientation(Number.isFinite(p.pitch)?p.pitch:pitch,Number.isFinite(p.yaw)?p.yaw:yaw,false);
      syncNightControls();
      $('roads').checked=showRoads;
      $('terrain').checked=showTerrain;$('buildings').checked=showBuildings;
      airportMenu.value=airport.id;$('extent').value=view;$('speed').value=String(speed);$('sat').checked=satellite;
      draw();
    }
    function setPlay(on){
      playing=on;cancelAnimationFrame(handle);
      $('play').setAttribute('aria-pressed',String(on));
      if(aircraftFollowId())syncFollowControls(aircraftFollow.fix);
      $('play').setAttribute('aria-label',on?'Pause replay':time>=recordingSeconds?'Restart replay':'Play replay');
      if(on){if(time>=recordingSeconds) time=0;previousTick=performance.now();handle=requestAnimationFrame(tick);}
    }
    function tick(now){
      if(!playing) return;
      time=Math.min(recordingSeconds,time+Math.max(0,now-previousTick)*speed/1000);
      previousTick=now;
      if(!airportFlightIsActive())draw();
      if(time>=recordingSeconds){setPlay(false);save();}else handle=requestAnimationFrame(tick);
    }
    $('play').addEventListener('click',()=>{setPlay(!playing);save();});
    $('time').addEventListener('input',()=>{time=+$('time').value;setPlay(false);draw();});
    $('time').addEventListener('change',save);
    $('speed').addEventListener('change',()=>{speed=+$('speed').value;save();});
    $('extent').addEventListener('change',()=>{
      cancelAirportFlight();
      if(cityViews.has($('extent').value)){selectCity($('extent').value);save();return;}
      view=$('extent').value;selected='';fitGround();
      if(view==='surface' && speed>10){speed=10;$('speed').value='10';}
      draw();save();
    });
    $('sat').addEventListener('change',()=>{satellite=$('sat').checked;draw();save();});
    const goToSelectedAirport=()=>flyToAirport(airports.get(airportMenu.value));
    airportMenu.addEventListener('change',goToSelectedAirport);
    $('fly-current').addEventListener('click',goToSelectedAirport);
    $('tower-view').addEventListener('click',()=>{
      focusSFOFeature(data.sfoTower,'tower');
      const bounds=canvas.getBoundingClientRect();
      if(bounds.top<0 || bounds.bottom>window.innerHeight)canvas.scrollIntoView({block:'center',behavior:'instant'});
      save();
    });
    $('2d').addEventListener('click',()=>setDimension(false));$('3d').addEventListener('click',()=>setDimension(true));
    $('north-up').addEventListener('click',()=>{applyControlOrbit(pitch,0);finishControlOrbit();save();});
    $('pitch').addEventListener('input',()=>applyControlOrbit(+$('pitch').value,yaw));$('yaw').addEventListener('input',()=>applyControlOrbit(pitch,+$('yaw').value));
    $('bridges').addEventListener('change',()=>{showBridges=$('bridges').checked;draw();save();});
    $('roads').addEventListener('change',()=>{showRoads=$('roads').checked;draw();save();});
    $('terrain').addEventListener('change',()=>{showTerrain=$('terrain').checked;draw();save();});
    $('buildings').addEventListener('change',()=>{showBuildings=$('buildings').checked;draw();save();});
    $('trails').addEventListener('change',()=>{showTrails=$('trails').checked;draw();});
    $('labels').addEventListener('change',()=>{showLabels=$('labels').checked;draw();});
    $('sources').addEventListener('click',()=>{$('notes').open=true;$('notes').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});});
    /* @include gestures3d.js */
    canvas.addEventListener('click',e=>{
      if(suppressClick){suppressClick=false;return;}
      const r=canvas.getBoundingClientRect(), x=e.clientX-r.left,y=e.clientY-r.top;
      if(iadActive && pickIadLounge(x,y))return;
      if(pickMapTraffic(x,y,e.pointerType==='touch' || matchMedia('(pointer: coarse)').matches))return;
      selected='';
      const closest=geo.airports.filter(a=>!cam || cam.withinDepth(a.lon,a.lat)).map(a=>{const [ax,ay]=projectTrack(a.lon,a.lat,airfieldElevation(a.id));return [Math.hypot(ax-x,ay-y),a];}).sort((a,b)=>a[0]-b[0])[0];
      if(closest && closest[0]<14 && (view!=='surface' || closest[1].id!==airport.id)){
        flyToAirport(closest[1]);return;
      }
      lastUiTime=-1;draw();save();
    });
    $('coverage').textContent='The regional archive contains 1,264 airborne track IDs. Its receiver footprint includes approaches and overflights from 36.85° to 38.95° N, 123.65° to 121.15° W. A dashed outline marks that extent in the nine-county view. The airport inventory covers 33 operating land airports and one seaplane base in the nine Bay Area counties. Nineteen stations reported airport weather.';
    $('ground-method').textContent=data.surfaceNote;
    /* @include recorded-flight-search.js */
    /* @include traffic-search.js */
    $('time').max=recordingSeconds;
    if(iadActive)setupIadInterface();
    if(fogActive)setupFogInterface();
    setupRecordingMenu();
    refreshColors();restore(window.openai?.widgetState);
    if(['region','core','airport','surface'].includes(query.get('view')) || cityViews.has(query.get('view'))){
      const qAirport=query.get('airport')?.toUpperCase(), qTime=Number(query.get('t'));
      restore({modelContent:{airport:airports.has(qAirport)?qAirport:airport.id,secondsAfterNoon:Number.isFinite(qTime)?clamp(qTime,0,recordingSeconds):0},privateContent:{view:query.get('view'),speed:replayRates.includes(+query.get('speed'))?+query.get('speed'):fogActive?300:10}});
    }
    if(fogActive && !query.get('view')){
      restore({modelContent:{airport:'SFO',secondsAfterNoon:Number(query.get('t'))||0},privateContent:{view:'airport',speed:replayRates.includes(+query.get('speed'))?+query.get('speed'):300}});
    }
    if(iadActive && !query.get('view')){
      restore({modelContent:{airport:'IAD',secondsAfterNoon:Number(query.get('t'))||0},privateContent:{view:'surface',speed:5}});
      selectCity('iad-terminal');
    }
    if(cityViews.has(query.get('view')))selectCity(query.get('view'));
    if(query.has('night')){nightLights=query.get('night')==='1';syncNightControls();}
    if(query.has('bridges'))$('bridges').checked=showBridges=query.get('bridges')!=='0';
    if(query.has('roads'))$('roads').checked=showRoads=query.get('roads')!=='0';
    if(query.has('terrain')) $('terrain').checked=showTerrain=query.get('terrain')!=='0';
    if(query.has('buildings')) $('buildings').checked=showBuildings=query.get('buildings')!=='0';
    if(iadActive && !query.has('dimension') && !cityViews.has(query.get('view'))){
      setDimension(true,false);setOrientation(48,18,false);
    }
    if(!query.size && !window.openai?.widgetState){
      view='surface';$('extent').value=view;speed=5;$('speed').value='5';
      setDimension(true,false);setOrientation(55,26,false);
    }
    if(query.get('dimension')==='2'){setDimension(false,false);if(query.has('yaw'))setOrientation(pitch,+query.get('yaw')||0,false);}
    if(query.get('dimension')==='3'){
      setDimension(true);
      if(query.has('pitch') || query.has('yaw'))setOrientation(query.has('pitch')?+query.get('pitch'):pitch,query.has('yaw')?+query.get('yaw'):yaw);
    }
    size();
    const startingZoom=Number(query.get('zoom'));
    if(startingZoom>0 && Number.isFinite(startingZoom))changeZoom(startingZoom);
    if(query.get('landmark')==='tower') {
      const orientation={};
      if(query.has('pitch') && Number.isFinite(+query.get('pitch')))orientation.pitch=+query.get('pitch');
      if(query.has('yaw') && Number.isFinite(+query.get('yaw')))orientation.yaw=+query.get('yaw');
      focusSFOFeature(data.sfoTower,'tower',orientation);
    }else if(query.has('gate') && airport.id==='SFO') {
      const gate=data.sfoApron.gates.find(gate=>gate.ref.toUpperCase()===query.get('gate').toUpperCase());
      if(gate)focusSFOFeature(gate,'gate');
    }
    if(iadActive && query.get('lounge')){
      const orientation={threeD:query.get('dimension')!=='2'};
      if(query.has('pitch') && Number.isFinite(+query.get('pitch')))orientation.pitch=+query.get('pitch');
      if(query.has('yaw') && Number.isFinite(+query.get('yaw')))orientation.yaw=+query.get('yaw');
      focusIadLounge(query.get('lounge'),orientation);
    }
    const requestedTrack=query.get('track');
    if(requestedTrack){
      if(localSegmentsById.has(requestedTrack) || followArchive.tracks[requestedTrack]){
        selected=requestedTrack;
        const local=trafficPositionsAt(time,false,selected).get(selected);
        const bounds=adjacentFollowReports(selected,time);
        const point=selectedFlightAt(time,local) || followReportPoint(bounds.before || bounds.after);
        if(point){selectTraffic(point,query.get('follow')==='1');lastUiTime=-1;draw();}
      }else{
        const target=trafficPositionsAt(time,false,requestedTrack).get(requestedTrack);
        if(target){selectTraffic(target,false);lastUiTime=-1;draw();}
      }
    }
    if(selected && ['cockpit','chase'].includes(query.get('camera')))changeFlightView(query.get('camera'));
    $('play').disabled=false;
    /* @include promo-camera.js */
    /* @include skywatch-engine.js */
    if(query.get('play')==='1' && !matchMedia('(prefers-reduced-motion:reduce)').matches)setPlay(true);
    if(selected && ['exterior','cutaway','side'].includes(query.get('inspect')))openAircraftInspection(query.get('inspect'));
    new ResizeObserver(size).observe(canvas);
    const flyTarget=airports.get(query.get('fly')?.toUpperCase());
    if(flyTarget)requestAnimationFrame(()=>flyToAirport(flyTarget));
    window.addEventListener('openai:set_globals',e=>{if(e.detail?.globals?.widgetState) restore(e.detail.globals.widgetState);});
    document.addEventListener('visibilitychange',()=>{if(document.hidden && playing){setPlay(false);save();}});
  } catch(error) {
    $('count').textContent='Unable to load replay data. '+error.message;
    console.error(error);
  }
})();
