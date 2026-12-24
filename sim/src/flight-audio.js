// Optional synthesized airflow and engine tone. Level follows recorded ground
// speed; there is no recorded cockpit audio in the archive.
const flightAudio={on:false,context:null};
function startFlightAudio(){
  const Context=window.AudioContext||window.webkitAudioContext;
  if(!Context)return false;
  if(flightAudio.context){flightAudio.context.resume();return true;}
  const context=new Context(),length=context.sampleRate*4,buffer=context.createBuffer(1,length,context.sampleRate),samples=buffer.getChannelData(0);
  let brown=0;
  for(let i=0;i<length;i++){brown=(brown+.03*(Math.random()*2-1))/1.02;samples[i]=brown*3.2;}
  // Cross-fade the loop so it has no audible seam.
  const seam=Math.floor(context.sampleRate*.25);
  for(let i=0;i<seam;i++){const f=i/seam;samples[i]=samples[i]*f+samples[length-seam+i]*(1-f);}
  const noise=context.createBufferSource();noise.buffer=buffer;noise.loop=true;noise.loopEnd=(length-seam)/context.sampleRate;
  const wind=context.createBiquadFilter();wind.type='bandpass';wind.Q.value=.5;
  const rumble=context.createBiquadFilter();rumble.type='lowpass';rumble.frequency.value=130;
  const tone=context.createOscillator(),toneGain=context.createGain(),master=context.createGain();
  tone.type='triangle';toneGain.gain.value=0;master.gain.value=0;
  noise.connect(wind).connect(master);noise.connect(rumble).connect(master);tone.connect(toneGain).connect(master);master.connect(context.destination);
  noise.start();tone.start();
  Object.assign(flightAudio,{context,wind,tone,toneGain,master});
  return true;
}
function updateFlightAudio(speedKt,verticalSpeed,chase){
  const a=flightAudio;if(!a.context)return;
  const now=a.context.currentTime,live=a.on && playing && flightViewMode!=='map' && Number.isFinite(speedKt),v=clamp((speedKt||0)/450,0,1.2);
  a.master.gain.setTargetAtTime(live?(chase?.34:.22)*(.35+v):0,now,.12);
  a.wind.frequency.setTargetAtTime(220+1500*v,now,.3);
  a.tone.frequency.setTargetAtTime(74+70*v+clamp((verticalSpeed||0)/3000,-.5,1)*20,now,.5);
  a.toneGain.gain.setTargetAtTime(.05+.05*clamp((verticalSpeed||0)/2500,0,1),now,.5);
}
