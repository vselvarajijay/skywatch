// Grid samples contain both cloud coverage and a reflectance-weighted cloud value.
const cityLightGrid = (() => {
  const source = data.cityLight;
  const epoch = new Date(source.epoch);
  const year = epoch.getUTCFullYear();
  const yearStart = Date.UTC(year, 0, 1);
  const nextYear = Date.UTC(year + 1, 0, 1);
  const [west, south, east, north] = source.bounds;
  return {
    width: source.width, height: source.height, west, east, south, north,
    southMerc: merc(south), northMerc: merc(north),
    yearDays: (nextYear - yearStart) / 86400000,
    dayIndex: Math.floor((epoch.getTime() - yearStart) / 86400000),
    utcMinutes: epoch.getUTCHours() * 60 + epoch.getUTCMinutes(),
    frames: source.frames.map(frame => ({
      seconds: frame.seconds,
      bytes: Uint8Array.from(atob(frame.grid), byte => byte.charCodeAt(0))
    }))
  };
})();

function cityLight(seconds, lon = -122.375, lat = 37.619) {
  const grid = cityLightGrid;
  const utcMinute = grid.utcMinutes + seconds / 60;
  const yearAngle = (2 * Math.PI / grid.yearDays) * (grid.dayIndex + (utcMinute - 720) / 1440);
  const c1 = Math.cos(yearAngle), s1 = Math.sin(yearAngle);
  const c2 = Math.cos(2 * yearAngle), s2 = Math.sin(2 * yearAngle);
  const equationOfTime = 229.18 * (.000075 + .001868 * c1 - .032077 * s1 - .014615 * c2 - .040849 * s2);
  const declination = .006918 - .399912 * c1 + .070257 * s1 - .006758 * c2 + .000907 * s2
    - .002697 * Math.cos(3 * yearAngle) + .00148 * Math.sin(3 * yearAngle);
  const hourAngle = ((utcMinute + equationOfTime + 4 * lon) / 4 - 180) * radians;
  const latRad = lat * radians;
  const cosDecl = Math.cos(declination), sinDecl = Math.sin(declination);
  const cosHour = Math.cos(hourAngle), cosLat = Math.cos(latRad), sinLat = Math.sin(latRad);
  const east = -cosDecl * Math.sin(hourAngle);
  const north = cosLat * sinDecl - sinLat * cosDecl * cosHour;
  const up = sinLat * sinDecl + cosLat * cosDecl * cosHour;
  const elevation = Math.asin(clamp(up, -1, 1)) / radians;
  const azimuth = (Math.atan2(east, north) / radians + 360) % 360;

  let cloudCover = null, cloudWeight = null;
  if (!fogActive && lon >= grid.west && lon <= grid.east && lat >= grid.south && lat <= grid.north) {
    const x = clamp((lon - grid.west) / (grid.east - grid.west) * grid.width - .5, 0, grid.width - 1);
    const y = clamp((grid.northMerc - merc(lat)) / (grid.northMerc - grid.southMerc) * grid.height - .5, 0, grid.height - 1);
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const topLeft = 2 * (iy * grid.width + ix);
    const topRight = topLeft + (ix + 1 < grid.width ? 2 : 0);
    const stride = iy + 1 < grid.height ? 2 * grid.width : 0;
    function spatialValue(frame, channel) {
      const a = topLeft + channel, b = topRight + channel, bytes = frame.bytes;
      const upper = (1 - fx) * bytes[a] + fx * bytes[b];
      const lower = (1 - fx) * bytes[a + stride] + fx * bytes[b + stride];
      return ((1 - fy) * upper + fy * lower) / 255;
    }
    let later = 0;
    while (later + 1 < grid.frames.length && grid.frames[later].seconds < seconds) later++;
    const next = grid.frames[later], last = grid.frames[Math.max(0, later - 1)];
    const mix = next === last ? 0 : clamp((seconds - last.seconds) / (next.seconds - last.seconds), 0, 1);
    cloudCover = (1 - mix) * spatialValue(last, 0) + mix * spatialValue(next, 0);
    cloudWeight = (1 - mix) * spatialValue(last, 1) + mix * spatialValue(next, 1);
  }

  // The renderer uses relative weights. The sun sets the light direction;
  // nearby masked cloud brightness softens its contribution on the dark map.
  const softening = cloudCover === null ? .25 : .58 * cloudCover + .42 * cloudWeight;
  const daylight = Math.sqrt(Math.max(0, up));
  const direct = clamp((.55 + .52 * daylight) * (1 - .87 * softening), 0, 1);
  const ambient = clamp(.28 + .18 * daylight + .26 * softening, 0, 1);
  const shadow = clamp((.75 + .20 * daylight) * (1 - .91 * softening), 0, 1);
  const daylightLabel = cloudCover === null ? 'Solar geometry' : cloudCover < .1 ? 'Mostly clear'
    : cloudCover < .45 ? 'Partial cloud' : cloudCover < .8 ? 'Cloud-softened' : 'Extensive cloud';
  return {east, north, up, elevation, azimuth, direct, ambient, shadow, cloudCover, daylightLabel};
}
