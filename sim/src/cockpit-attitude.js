const cockpitAttitudeFrame={x:-66,y:-57,width:132,height:117};

function cockpitAttitudeLayout(width,height){
  const compact=width<560 || height<400;
  const scale=compact?.76:Math.min(1,height/480);
  // Leave at least 66 CSS pixels for the lower instrument strip on a phone.
  const bottom=cockpitAttitudeFrame.y+cockpitAttitudeFrame.height;
  const y=Math.min(height*.70,height-66-bottom*scale);
  return {x:Math.round(width*.5),y:Math.round(y),scale};
}

function cockpitAttitudeBounds(width,height){
  const {x,y,scale}=cockpitAttitudeLayout(width,height),frame=cockpitAttitudeFrame;
  return [x+frame.x*scale,y+frame.y*scale,x+(frame.x+frame.width)*scale,y+(frame.y+frame.height)*scale];
}

// The attitude estimate has its own display. Its moving horizon is independent
// of the forward camera, which follows the flight path and keeps roll level.
function paintCockpitAttitude(ctx,width,height,readings){
  const {x,y,scale}=cockpitAttitudeLayout(width,height),frame=cockpitAttitudeFrame;
  const {pitch,bank,attitudeValid,airborne,gap}=readings;
  const available=airborne && attitudeValid && !gap && Number.isFinite(pitch) && Number.isFinite(bank);
  const radians=Math.PI/180;
  const stroke='#b9d3d0',amber='#ffd796';

  ctx.save();
  ctx.translate(x,y);
  ctx.scale(scale,scale);
  ctx.lineJoin='round';ctx.lineCap='round';
  ctx.fillStyle='#101d24ed';ctx.strokeStyle='#a9c7bf80';ctx.lineWidth=1;
  ctx.beginPath();ctx.roundRect(frame.x,frame.y,frame.width,frame.height,7);ctx.fill();ctx.stroke();

  // Clip only the moving world. Pitch changes move the horizon in the
  // aircraft's vertical frame and a right turn rotates the sky to the left.
  ctx.save();
  ctx.beginPath();ctx.roundRect(-61,-51,122,87,3);ctx.clip();
  if(available){
    ctx.save();
    ctx.rotate(-bank*radians);
    const pixelsPerDegree=2.8, horizonY=pitch*pixelsPerDegree;
    ctx.fillStyle='#284a58';ctx.fillRect(-180,-200,360,200+horizonY);
    ctx.fillStyle='#494137';ctx.fillRect(-180,horizonY,360,200-horizonY);
    ctx.strokeStyle='#e2ece5';ctx.lineWidth=1.4;
    ctx.beginPath();ctx.moveTo(-120,horizonY);ctx.lineTo(120,horizonY);ctx.stroke();
    ctx.strokeStyle=stroke;ctx.fillStyle='#e1eeeb';ctx.lineWidth=1;
    ctx.textAlign='left';ctx.textBaseline='middle';ctx.font='9px ui-monospace,monospace';
    const first=Math.ceil((pitch-21)/5)*5,last=Math.floor((pitch+21)/5)*5;
    for(let degrees=first;degrees<=last;degrees+=5){
      if(!degrees)continue;
      const y=(pitch-degrees)*pixelsPerDegree;
      const major=degrees%10===0,half=major?16:8;
      ctx.beginPath();ctx.moveTo(-half,y);ctx.lineTo(half,y);
      if(major){
        const tick=y+Math.sign(degrees)*2.5;
        ctx.moveTo(-half,tick);ctx.lineTo(-half,y);ctx.moveTo(half,tick);ctx.lineTo(half,y);
        ctx.fillText(String(Math.abs(degrees)),half+4,y);
      }
      ctx.stroke();
    }
    ctx.restore();

    // The white triangle moves across fixed bank marks. The aircraft datum
    // stays centered while the terrain side of the display rolls beneath it.
    ctx.strokeStyle=stroke;ctx.lineWidth=1;
    for(const degrees of [-45,-30,-20,-10,0,10,20,30,45]){
      const a=degrees*radians,outer=42,inner=degrees%30===0?36:39;
      ctx.beginPath();ctx.moveTo(Math.sin(a)*outer,-Math.cos(a)*outer);
      ctx.lineTo(Math.sin(a)*inner,-Math.cos(a)*inner);ctx.stroke();
    }
    ctx.save();ctx.rotate(bank*radians);
    ctx.fillStyle='#edf5ef';ctx.beginPath();ctx.moveTo(0,-35);ctx.lineTo(3,-29);
    ctx.lineTo(-3,-29);ctx.closePath();ctx.fill();ctx.restore();
    ctx.beginPath();
    for(const side of [-1,1]){
      ctx.moveTo(side*28,0);ctx.lineTo(side*10,0);ctx.lineTo(side*10,4);
    }
    ctx.strokeStyle='#172024';ctx.lineWidth=4.5;ctx.stroke();
    ctx.strokeStyle=amber;ctx.lineWidth=2.3;ctx.stroke();
    ctx.fillStyle=amber;ctx.fillRect(-2,-2,4,4);
  }else{
    ctx.fillStyle='#1b282e';ctx.fillRect(-61,-51,122,87);
    ctx.font='550 12px ui-monospace,monospace';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillStyle=gap || airborne?amber:stroke;
    ctx.fillText(gap || airborne?'NO DATA':'ON GROUND',0,-5);
  }
  ctx.restore();

  ctx.textBaseline='middle';ctx.font='600 10px ui-monospace,monospace';
  ctx.textAlign='left';ctx.fillStyle='#e6f2ea';ctx.fillText('ATT',-56,48);
  ctx.textAlign='right';ctx.fillStyle='#a9c1b9';ctx.fillText('EST',56,48);
  ctx.restore();
}
