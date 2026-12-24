const wxReportTime = new Intl.DateTimeFormat('en-US', {
  timeZone: localTimeZone, hour: 'numeric', minute: '2-digit'
});
const wxCover = {CLR:'Clear',SKC:'Clear',NSC:'No significant clouds',FEW:'Few clouds',SCT:'Scattered',BKN:'Broken',OVC:'Overcast',VV:'Vertical visibility'};
const wxCompass = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
let lastWxRenderKey = '';
function updateWeather(airport, seconds) {
  const station = weather.stations[airport.id];
  const minute = Math.floor(seconds / 60);
  const obs = station?.observations.findLast(report => report.minute <= minute);
  const age = obs ? minute - obs.minute : null;
  const key = [airport.id,obs?.utc,age > 90 ? age : ''].join('|');
  if (key === lastWxRenderKey) return;
  lastWxRenderKey = key;
  $('wx').hidden = !obs;
  $('report').hidden = !obs;
  if (!obs) {
    $('wx-time').textContent = airport.id + ' · No local report at this time';
    $('raw').textContent = '';
    return;
  }
  const clock = wxReportTime.format(new Date(obs.utc));
  $('wx-time').textContent = station.icao + ' · ' + clock + ' ' + localZone + (age > 90 ? ' · '+age+' min old' : '');
  const format = (value, unit) => Number.isFinite(value) ? value.toLocaleString('en-US') + unit : 'Unreported';
  $('temp').textContent = format(obs.temperatureF,' °F');
  $('vis').textContent = fogActive?reportedVisibility(obs):format(obs.visibilityMi,' mi');
  const degrees = obs.windFromDeg;
  const mode = obs.windKt === 0 ? 'calm' : obs.windVariable ? 'variable' : Number.isFinite(degrees) ? 'directional' : 'unknown';
  $('wind-rose').dataset.mode = mode;
  if (mode === 'directional') $('wind-needle').setAttribute('transform','rotate('+degrees+' 20 27)');
  const hints = [];
  if (mode === 'directional') hints.push('From '+wxCompass[Math.round(degrees/22.5)%16]+' '+Math.round(degrees)+'°');
  if (mode === 'variable') hints.push('Variable direction');
  if (Number.isFinite(obs.gustKt)) hints.push('Gusts '+obs.gustKt+' kt');
  $('wind').textContent = mode === 'calm' ? 'Calm' : format(obs.windKt,' kt');
  $('wind-from').textContent = hints.join(' · ');
  $('wind-from').hidden = !hints.length;
  const [first,...upper] = obs.clouds || [];
  $('cloud').textContent = first ? (wxCover[first.cover] || first.cover || 'Unreported') : 'Unreported';
  const layers = [];
  if (Number.isFinite(first?.baseFt)) layers.push(format(first.baseFt,' ft'));
  for (const layer of upper) {
    const cover = wxCover[layer.cover] || layer.cover || 'Unreported';
    layers.push(cover + (Number.isFinite(layer.baseFt) ? ' '+format(layer.baseFt,' ft') : ''));
  }
  $('sky-layers').textContent = layers.join(' · ');
  $('sky-layers').hidden = !layers.length;
  $('raw').textContent = obs.raw || '';
}
