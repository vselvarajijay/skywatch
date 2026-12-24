// Passenger connections from MWAA's November 2026 airport map. Paths between
// docks, departures and dwell times are illustrative, independent of ADS-B.
// https://www.flydulles.com/sites/flydulles.com/files/2026-11/terminal-entire_airport_web_version.pdf
function createIadLounges(layout){
  const latitude=layout?.bbox ? (layout.bbox[1]+layout.bbox[3])/2 : 38.95;
  const metresLat=111132,metresLon=111320*Math.cos(latitude*Math.PI/180);
  const distance=(a,b)=>Math.hypot((a[0]-b[0])*metresLon,(a[1]-b[1])*metresLat);
  const mix=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
  function route(id,from,corners,travel,dwell){
    const points=[corners[0]];
    for(let i=1;i<corners.length-1;i++){
      const a=corners[i-1],b=corners[i],c=corners[i+1];
      const radius=Math.min(20,distance(a,b)*.4,distance(b,c)*.4);
      const before=mix(b,a,radius/distance(a,b)),after=mix(b,c,radius/distance(b,c));
      for(let j=0;j<=10;j++){
        const t=j/10;
        points.push(mix(mix(before,b,t),mix(b,after,t),t));
      }
    }
    points.push(corners.at(-1));
    const distances=[0];
    for(let i=1;i<points.length;i++)distances.push(distances[i-1]+distance(points[i-1],points[i]));
    const to='Concourse D';
    return {id,name:from+' ↔ '+to,from,to,points,distances,length:distances.at(-1),travel,dwell};
  }
  const terminal=route('terminal-d','Main terminal',[
    [-77.44844,38.95158],[-77.44894,38.95158],[-77.44918,38.95084],
    [-77.45484,38.95089],[-77.45503,38.95061],[-77.45498,38.94719],
    [-77.45476,38.94698],[-77.45161,38.94694],[-77.45161,38.94577]
  ],320,78);
  const aGates=route('a-d','Concourse A',[
    [-77.44419,38.94857],[-77.44419,38.94719],[-77.44443,38.94704],
    [-77.45142,38.94710],[-77.45145,38.94694],[-77.45145,38.94577]
  ],215,64);
  const units=[
    {id:'lounge-1',name:'Mobile lounge 1',route:terminal,offset:112},
    {id:'lounge-2',name:'Mobile lounge 2',route:terminal,offset:112+terminal.travel+terminal.dwell},
    {id:'lounge-3',name:'Mobile lounge 3',route:aGates,offset:0}
  ];
  function position(unit,seconds){
    const r=unit.route,leg=r.dwell+r.travel,period=2*leg;
    const phase=((seconds+unit.offset)%period+period)%period;
    const reverse=phase>=leg,elapsed=phase%leg;
    const t=Math.max(0,elapsed-r.dwell),ramp=12;
    // Integrate a trapezoidal speed profile, including the final braking ramp.
    const cruise=r.length/(r.travel-ramp);
    const remaining=r.travel-t;
    let along,speed;
    if(t<ramp){speed=cruise*t/ramp;along=.5*speed*t;}
    else if(remaining<ramp){speed=cruise*remaining/ramp;along=r.length-.5*speed*remaining;}
    else{speed=cruise;along=cruise*(t-.5*ramp);}
    const at=reverse?r.length-along:along;
    let i=1;
    while(i<r.distances.length-1 && at>r.distances[i])i++;
    const a=r.points[i-1],b=r.points[i],delta=r.distances[i]-r.distances[i-1];
    const p=mix(a,b,(at-r.distances[i-1])/delta);
    const east=(b[0]-a[0])*metresLon/delta,north=(b[1]-a[1])*metresLat/delta;
    // Opposing vehicles keep separate lanes, converging on the boarding dock.
    const lane=(reverse?-1:1)*3.3*Math.min(1,at/30,(r.length-at)/30);
    const bodyHeading=(Math.atan2(east,north)*180/Math.PI+360)%360;
    const heading=reverse?(bodyHeading+180)%360:bodyHeading;
    return {id:unit.id,name:unit.name,route:r.name,routeId:r.id,from:reverse?r.to:r.from,to:reverse?r.from:r.to,
      lon:p[0]+north*lane/metresLon,lat:p[1]-east*lane/metresLat,model:'mobile-lounge',bodyHeading,heading,speed:speed*1.943844,
      state:elapsed<r.dwell?'Docked':'In transit',simulated:true};
  }
  // Illustrative parked unit at the apron staging bays by International Arrivals.
  const planeMate={id:'plane-mate',model:'plane-mate',name:'Plane-Mate',state:'Parked',
    lon:-77.45283,lat:38.95154,heading:180,speed:0,simulated:true};
  return {routes:[terminal,aGates],positions:seconds=>[...units.map(unit=>position(unit,seconds)),planeMate]};

}
