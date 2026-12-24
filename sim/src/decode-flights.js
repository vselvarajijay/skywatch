function decodeFlightBytes(bytes) {
  let cursor = 4;
  const headerSize = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true);
  const tracks = JSON.parse(new TextDecoder().decode(bytes.subarray(cursor, cursor + headerSize)));
  cursor += headerSize;
  for (const track of tracks) {
    track[4] = track[4].map(length => Array.from({length}, () => new Array(6)));
  }
  for (let field = 0; field < 6; field++) {
    const scale = (field === 0 || field >= 4) ? 10 : 1;
    for (const track of tracks) {
      for (const segment of track[4]) {
        let previous = 0;
        for (const point of segment) {
          let code = 0;
          let shift = 0;
          let byte;
          do {
            byte = bytes[cursor++];
            code |= (byte & 127) << shift;
            shift += 7;
          } while (byte & 128);
          if (code === 0) {
            point[field] = null;
          } else {
            const zigzag = code - 1;
            previous += (zigzag >>> 1) ^ -(zigzag & 1);
            point[field] = previous / scale;
          }
        }
      }
    }
  }
  if (cursor !== bytes.length) throw new Error('Flight data length mismatch');
  return tracks;
}
