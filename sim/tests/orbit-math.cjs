const assert = require("assert/strict"),
  fs = require("fs");
const { join } = require("node:path");
const root = join(__dirname, "..", "src");
const cases = new Function(
  ["view3d.js", "orbit-pivot.js"]
    .map((p) => fs.readFileSync(join(root, p), "utf8"))
    .join("\n") +
    `
const radians=Math.PI/180,merc=lat=>Math.log(Math.tan(Math.PI/4+lat*radians/2))/radians;
let W=1074,H=640,centerX,centerY,panX,panY,k,cam,is3D,pitch,yaw,feet,view='surface',airport={id:'SFO'};
const airfieldElevation=()=>13,airportFlightReference=x=>x,aircraftFollowReference=()=>feet;
function setManualCameraReference(f){feet=f}
function makeMapCamera(s=k){return is3D||yaw!==0?make3DView(W,H,s,centerX,centerY,is3D?pitch:0,yaw,feet):null;}
function projectTrack(lon,lat,alt){return cam?cam.project(lon,lat,alt):[W/2+(lon-centerX)*k,H/2-(merc(lat)-centerY)*k];}
let n=0,maxError=0,maxPanDrift=0;
const target={lon:-122.375,lat:37.619,alt:211};
for(const oldPitch of [0,1,35,55,75,88,89.999,90])for(const newPitch of [0,19,55,88.9,89.999,90])
for(const startYaw of [-179.9,-33,0,140])for(const turn of [-170,-15,0,44,179])
for(const mag of [.65,1,2.8])for(const alt of [11,220,12000,42000]){
  pitch=oldPitch;yaw=startYaw;is3D=oldPitch!==0 || newPitch!==0;
  feet=alt===42000?41900:13;panX=.21;panY=-.04;k=16250;target.alt=alt;
  centerX=-122.383;centerY=merc(37.611);cam=makeMapCamera();
  const origin=[centerX-panX,centerY-panY];const a=projectTrack(target.lon,target.lat,target.alt);
  const hover=[a[0]+38,a[1]-16];const pivot=captureOrbitAnchor(target,...hover);
  pitch=newPitch;yaw=((startYaw+turn+540)%360)-180;k*=mag;
  const dest=[hover[0]+13.5,hover[1]-9.2];
  placeOrbitAnchor(pivot,...dest,k);cam=makeMapCamera();
  const pos=projectTrack(target.lon,target.lat,target.alt);
  const error=Math.hypot(pos[0]-(dest[0]+pivot.offsetX),pos[1]-(dest[1]+pivot.offsetY));
  if(error>1e-5 || !Number.isFinite(error))throw Error(JSON.stringify({oldPitch,newPitch,startYaw,turn,mag,alt,error,pos,dest}));
  maxError=Math.max(error,maxError);
  maxPanDrift=Math.max(maxPanDrift,Math.hypot(origin[0]-(centerX-panX),origin[1]-(centerY-panY)));
  if(cam&&!cam.withinDepth(target.lon,target.lat))throw Error('anchor clipped');
  n++;
}
return {n,maxError,maxPanDrift};`,
)();
console.log(cases);
assert(cases.maxPanDrift < 1e-9);
