const faaRegistrySource='https://github.com/PlaneQuery/OpenAirframes/releases/tag/openairframes-2026-12-13-main';
// Service serials sit outside the civil register. These two recorded hex/serial
// pairs are corroborated by https://planetrack.ai/aircraft/ae268e and
// https://planetrack.ai/aircraft/ae4cf7. The type code must also agree if supplied.
const coastGuardAirframes=new Map([
  ['ae268e',{reg:'6556',type:'AS65',paint:['#ed502d','#ed502d','#f3f5ef'],
    spec:['MH-65 Dolphin',13.54,11.94,2,'rotor','https://www.dcms.uscg.mil/Our-Organization/Assistant-Commandant-for-Acquisitions-CG-9/Programs/Air-Programs/SRR-MH-65/'],
    engine:'Turbomeca Arriel 2C2-CG'}],
  ['ae4cf7',{reg:'2714',type:'C27J',paint:['#f0f2ef','#e95030','#234b82'],
    spec:['HC-27J Spartan',22.71,28.70,2,'prop','https://www.dcms.uscg.mil/Our-Organization/Assistant-Commandant-for-Acquisitions-CG-9/Programs/Air-Programs/MRS-HC-144-C27J/']}]
]);
function lookupCoastGuardAirframe(segment){
  const entry=coastGuardAirframes.get(segment?.id);
  if(!entry || entry.reg!==segment.reg || (segment.type && segment.type!==entry.type))return null;
  return entry;
}
function lookupAircraftRegistry(segment){
  const entry=data.aircraftRegistry.aircraft[segment.id];
  if(!entry || entry.reg!==segment.reg || (segment.type && entry.type && segment.type!==entry.type))return null;
  return {...entry,engineBasis:'FAA registry · '+data.aircraftRegistry.date,engineSource:faaRegistrySource};
}
