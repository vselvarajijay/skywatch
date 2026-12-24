// ICAO operator designators in the December 13 recording, verified against
// FAA JO 7340.2R, chapter 3. Third-party privacy identifiers (e.g. FFL) and
// local operations vehicle callsigns (e.g. OPS) do not identify a carrier.
Object.assign(operatorNames,{
  AAR:'Asiana Airlines', ABX:'ABX Air', AIC:'Air India', APZ:'Air Premia',
  BYF:'San Carlos Flight Center', CAL:'China Airlines', CAO:'Air China Cargo',
  CAP:'Civil Air Patrol', CCA:'Air China', CFC:'Canadian Armed Forces',
  CKK:'China Cargo Airlines', CKS:'Kalitta Air', CNS:'Cobalt Air',
  CSG:'China Southern Airlines Cargo', CXK:'ATP Flight School',
  EIN:'Aer Lingus', EJA:'NetJets Aviation', EJM:'Executive Jet Management',
  ELY:'EL AL Israel Airlines', ENY:'Envoy Air', EVA:'EVA Air',
  FJI:'Fiji Airways', JSX:'Delux Public Charter (JSX)', JTL:'Jet Linx Aviation',
  JZA:'Jazz Aviation', KAL:'Korean Air', KOW:'Baker Aviation',
  LJY:'LJ Aviation', LXJ:'Flexjet', MMY:'IASCO Flight Training',
  MNL:'Mountain Lion Aviation', MVJ:'Mira Vista Aviation', MXY:'Breeze Airways',
  PAL:'Philippine Airlines', PFT:'Paragon Airways', PRE:'Precision Aircraft Management',
  PTJ:'Patriots Jet Team', PXT:'Pacific Coast Jet', QXE:'Horizon Air',
  RCH:'Air Mobility Command', REH:'REACH Air Medical Services',
  SAS:'Scandinavian Airlines', SYB:'Skyservice Business Aviation',
  TAI:'TACA International Airlines', TIV:'Thrive Aviation', TOG:'CSM Aviation',
  TWY:'Sunset Aviation', TZP:'ZIPAIR Tokyo', UAE:'Emirates', USCG:'U.S. Coast Guard',
  VIR:'Virgin Atlantic', VJA:'JetSelect (Vista America)', VOI:'Volaris',
  VOS:'Vuela El Salvador', WCC:'West Coast Charters', WJA:'WestJet',
  WSN:'Advanced Air', XSN:'McLean Aviation Services', XSR:'Executive Flight Services (Airshare)'
});
const flightOperators=new Map(Object.entries(operatorNames).map(([code,name])=>[code,{code,name}]));

function operatorFromCallsign(callsign,registration){
  // A tail number is also a valid broadcast flight ID. Require an operator
  // designator and a flight suffix, and decline registration-only broadcasts.
  if(!callsign || callsign===registration || !/^[A-Z]{3}[0-9][A-Z0-9]{0,4}$/.test(callsign))return null;
  return flightOperators.get(callsign.slice(0,3)) || null;
}
function operatorForAircraft(segment,callsign){
  if(lookupCoastGuardAirframe(segment))return flightOperators.get('USCG');
  return operatorFromCallsign(callsign,segment?.reg);
}
function flightOperatorAt(segment,seconds){
  if(segment.kind && segment.kind!=='aircraft')return null;
  const calls=segment.callsigns || [];
  return operatorForAircraft(segment,calls[bracket(calls,seconds)]?.[1]);
}

// Index confirmed local surface/air transitions once so a backwards seek or
// a paused replay returns exactly the counts supported at the selected time.
const operatorMovements=new Map();
if(data.flightRoutes){
  const registeredSegments=new Map();
  for(const segment of fleet)if(segment.reg)registeredSegments.set(segment.id,segment);
  for(const field of groundByAirport.values())for(const segment of field){
    if(segment.reg)registeredSegments.set(segment.id,segment);
  }
  for(const [id,legs] of Object.entries(data.flightRoutes.legs)){
    const movements=[];
    for(const leg of legs){
      const operator=operatorForAircraft(registeredSegments.get(id),leg.callsign);
      if(!operator)continue;
      for(const [endpoint,direction] of [[leg.from,'departures'],[leg.to,'arrivals']]){
        if(endpoint?.[2]!=='g')continue;
        const field=data.flightRoutes.airports[endpoint[0]]?.[0],second=endpoint[1];
        if(recordingAirports.has(field) && Number.isFinite(second))movements.push({second,field,direction,operator});
      }
    }
    movements.sort((a,b)=>a.second-b.second);
    const latest=new Map();
    for(const {second,field,direction,operator} of movements){
      // Close same-airframe, same-field reports of the same transition type
      // can recur around a runway handoff. Count only the first in the cluster.
      const key=field+'|'+direction,previous=latest.get(key);
      latest.set(key,second);
      if(second<0 || second>recordingSeconds || (previous!==undefined && second-previous<120))continue;
      let timeline=operatorMovements.get(operator.code);
      if(!timeline)operatorMovements.set(operator.code,timeline={arrivals:[],departures:[]});
      timeline[direction].push([second]);
    }
  }
  for(const timeline of operatorMovements.values()){
    timeline.arrivals.sort((a,b)=>a[0]-b[0]);
    timeline.departures.sort((a,b)=>a[0]-b[0]);
  }
}

let operatorTotalsSecond=null;
const operatorTotals=new Map();
function operatorTrafficAt(code,seconds,regionalPositions){
  if(!flightOperators.has(code))return null;
  const second=Math.floor(seconds);
  if(second!==operatorTotalsSecond){
    operatorTotals.clear();
    const positions=regionalPositions || trafficPositionsAt(seconds,false);
    for(const point of positions.values()){
      if(point.status==='lastSeen')continue;
      const operator=flightOperatorAt(point.segment,seconds);
      if(!operator)continue;
      let count=operatorTotals.get(operator.code);
      if(!count)operatorTotals.set(operator.code,count={airborne:0,ground:0,total:0});
      if(point.segment.kind==='aircraft')count.ground++;
      else count.airborne++;
      count.total++;
    }
    operatorTotalsSecond=second;
  }
  const active=operatorTotals.get(code) || {airborne:0,ground:0,total:0};
  const timeline=operatorMovements.get(code);
  return {...active,departures:timeline?bracket(timeline.departures,seconds)+1:0,
    arrivals:timeline?bracket(timeline.arrivals,seconds)+1:0};
}

function flightTelemetryAt(point,seconds,history){
  const age=Number.isFinite(point.lastReport)?Math.max(0,seconds-point.lastReport):null;
  const ground=Boolean(point.segment.kind);
  // ADS-B position reports give a track over the ground, not a nose heading.
  const heading=Number.isFinite(point.bearing)?(Math.round(point.bearing)%360+360)%360:null;
  const verticalRate=ground || point.status!=='tracked'?null:(history || detailHistory(point,seconds)).verticalRate;
  return {
    speed:Number.isFinite(point.speed)?point.speed:null,
    altitude:!ground && Number.isFinite(point.alt)?point.alt:null,
    heading,verticalRate,lastReportAge:age
  };
}
