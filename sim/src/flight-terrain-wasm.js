// Both flight cameras use the same terrain buffers for compositing and occlusion.
// Compile on first entry so map-only sessions never allocate a terrain module.
const flightTerrainWasm = (() => {
  let started=false, kernel=null, buffers=null;

  async function start(){
    started=true;
    try {
      const bytes=Uint8Array.from(atob('{{flight_terrain_wasm}}'),char=>char.charCodeAt(0));
      const result=await WebAssembly.instantiate(bytes,{env:{exp:Math.exp}});
      kernel=result.instance.exports;
    } catch {
      // A browser or content policy can disable WebAssembly. JS renders the same frame.
    }
  }

  function prepare(layer,texture,coast){
    // Reuse the same memory when moving between shoreline tiles or regional maps.
    const maskBytes=texture.mask.byteLength, heightBytes=texture.heights?.byteLength??0;
    const fineBytes=texture.detail?.grid.heights.byteLength??0;
    const coastBytes=coast?.data.byteLength??0, pixels=layer.width*layer.height;
    if(!buffers || buffers.maskBytes!==maskBytes || buffers.heightBytes!==heightBytes ||
       buffers.fineBytes!==fineBytes || buffers.coastBytes!==coastBytes || buffers.pixels<pixels){
      let end=Number(kernel.__heap_base.value);
      function reserve(bytes){
        const offset=Math.ceil(end/8)*8;
        end=offset+bytes;
        return offset;
      }
      const params=reserve(25*8), mask=reserve(maskBytes), heights=reserve(heightBytes);
      const fine=reserve(fineBytes), shoreline=reserve(coastBytes), colors=reserve(pixels*4), depth=reserve(pixels*4);
      const memory=kernel.memory;
      const extra=end-memory.buffer.byteLength;
      if(extra>0)memory.grow(Math.ceil(extra/65536));
      buffers={maskBytes,heightBytes,fineBytes,coastBytes,pixels,params,mask,heights,fine,shoreline,colors,depth,
        paramsView:new Float64Array(memory.buffer,params,25),bytes:new Uint8Array(memory.buffer),
        colorView:new Uint32Array(memory.buffer,colors,pixels),depthView:new Float32Array(memory.buffer,depth,pixels)};
    }
    const b=buffers;
    if(b.texture!==texture){
      b.bytes.set(texture.mask,b.mask);
      if(texture.heights){
        const h=texture.heights;
        b.bytes.set(new Uint8Array(h.buffer,h.byteOffset,h.byteLength),b.heights);
      }
      if(texture.detail){
        const h=texture.detail.grid.heights;
        b.bytes.set(new Uint8Array(h.buffer,h.byteOffset,h.byteLength),b.fine);
      }
      b.texture=texture;
    }
    if(b.coast!==coast){
      if(coast)b.bytes.set(coast.data,b.shoreline);
      b.coast=coast;
    }
    return b;
  }

  function render(layer,texture,coast,s){
    if(!started && typeof WebAssembly!=='undefined')start();
    if(!kernel)return false;
    try {
      const b=prepare(layer,texture,coast);
      // Matches the Camera parameter order in native/flight-terrain.c.
      const fine=texture.detail;
      b.paramsView.set([s.ux,s.uy,s.eastToGrid,s.northToGrid,s.eye,s.sinH,s.cosH,s.sinP,s.cosP,
        s.focal,s.near,s.maximum,s.lightScale,coast?.x0??0,coast?.y0??0,coast?.kx??0,coast?.ky??0,
        fine?.x0??0,fine?.y0??0,fine?.kx??0,fine?.ky??0,sceneLight.east,sceneLight.north,sceneLight.up,sceneLight.direct]);
      const flags=(s.regional?1:0)|(s.night?2:0)|(s.roads?4:0);
      kernel.raster(layer.width,layer.height,texture.w,texture.h,b.mask,s.heights?b.heights:0,
        coast?b.shoreline:0,coast?.size??0,fine?b.fine:0,fine?.grid.width??0,fine?.grid.height??0,b.colors,b.depth,flags,b.params);
      layer.colors.set(b.colorView.subarray(0,layer.colors.length));
      layer.depth.set(b.depthView.subarray(0,layer.depth.length));
      return true;
    } catch {
      // A failed allocation or runtime trap falls back even in the middle of playback.
      kernel=null;buffers=null;
      return false;
    }
  }
  return {render};
})();
