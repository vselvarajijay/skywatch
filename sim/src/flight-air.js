// Archived surface reports drive the air in the flight cameras: altimeter
// setting, wind on the water, and the reported high cloud layer.
const flightAirStations=Object.entries(weather.stations).map(([id,s])=>({
  station:s.icao??id,lat:s.lat??airports.get(id)?.lat,lon:s.lon??airports.get(id)?.lon,
  observations:(s.observations??[]).map(o=>{
    const setting=/\sA(\d{4})\b/.exec(o.raw??'');
    return {...o,altimeterInHg:o.altimeterInHg??(setting?Number(setting[1])/100:null)};
  }),
})).filter(s=>Number.isFinite(s.lat) && Number.isFinite(s.lon) && s.observations.length);
let flightAirCache={key:''};
function flightStationReading(lon,lat,seconds,usable){
  const minute=seconds/60,cos=Math.cos(lat*radians);
  let best=null,nearest=Infinity;
  for(const station of flightAirStations){
    const distance=Math.hypot((station.lon-lon)*cos,station.lat-lat);
    if(distance>=nearest || distance>3)continue;
    // Use the latest report issued by this moment; before the first, use it.
    const reports=station.observations.filter(usable);
    const report=reports.findLast?.(o=>o.minute<=minute)??reports[0];
    if(report){best={station,report};nearest=distance;}
  }
  return best;
}
function flightAirAt(point,seconds){
  const key=[Math.round(point.lon*20),Math.round(point.lat*20),Math.floor(seconds/60)].join('|');
  if(key===flightAirCache.key)return flightAirCache.value;
  const pressure=flightStationReading(point.lon,point.lat,seconds,o=>Number.isFinite(o.altimeterInHg));
  const wind=flightStationReading(point.lon,point.lat,seconds,o=>Number.isFinite(o.windKt))?.report;
  const sky=flightStationReading(point.lon,point.lat,seconds,o=>o.clouds?.length)?.report;
  const high=(sky?.clouds??[]).filter(c=>c.baseFt>=14000);
  const amount=Math.max(0,...high.map(c=>({FEW:.3,SCT:.55,BKN:.85,OVC:1})[c.cover]??0));
  const inHg=pressure?.report.altimeterInHg??null;
  const from=(wind?.windFromDeg??0)*radians,knots=wind?.windKt??0;
  const value={
    altimeter:inHg,station:pressure?.station.station??'',
    // Pressure altitude to altitude above sea level at this altimeter setting.
    // The fog and Dulles archives already store estimated altitude above sea level.
    baro:inHg && !localTraffic?145366.45*(Math.pow(inHg/29.92126,.190284)-1):0,
    wind:[-Math.sin(from)*knots,-Math.cos(from)*knots],
    cirrus:amount,cirrusHeight:(high[0]?.baseFt??20000)*.3048,
  };
  flightAirCache={key,value};
  return value;
}
// ADS-B reports pressure altitude. Correct it before placing an aircraft over
// surveyed terrain; the displayed "reported altitude" remains the raw value.
function flightSceneAltitude(point,seconds){
  if(!point || point.segment.kind || !Number.isFinite(point.alt))return point?.displayAlt??point?.alt??0;
  return displayTrafficAltitude(point.segment,point.status==='tracked'?seconds:point.lastReport??seconds,point.alt,flightAirAt(point,seconds).baro);
}
