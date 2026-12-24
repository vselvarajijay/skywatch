// December 18 full-day adsb.lol trace aa6b7e records UAL916 at Auckland
// before its SFO arrival. N77006 is listed as a 777-200ER in United's fleet filing.
// https://github.com/adsblol/globe_history_2024/releases/tag/v2024.12.18-planes-readsb-prod-0
// https://ir.united.com/static-files/f5aa00e8-86ca-4163-8c63-9a38711e693a#page=128
const promoFlight = {
  start: 2030,
  end: 2330,
  trackId: 'aa6b7e',
  callsign: 'UAL916',
  registration: 'N77006',
  aircraft: 'Boeing 777-200ER',
  origin: 'AKL',
  destination: 'SFO',
  runway: '28R',
  keyframes: [
    { time: 2031.8, label: 'Approach turn' },
    { time: 2135, label: 'Final approach' },
    { time: 2310.4, label: 'Runway threshold' },
  ],
  // Observed [seconds since 07:00 PST, estimated MSL feet] from dense-traffic.json.gz.
  // The outside samples bracket the clip for interpolation at both edit points.
  profile: [
    [2025.0, 3592], [2031.8, 3492], [2041.6, 3392], [2051.7, 3292],
    [2061.2, 3193], [2074.7, 2993], [2082.7, 2893], [2091.2, 2819],
    [2108.1, 2669], [2115.1, 2594], [2120.9, 2594], [2135.0, 2594],
    [2144.1, 2444], [2154.5, 2245], [2161.1, 2145], [2175.0, 1946],
    [2181.4, 1846], [2193.2, 1647], [2203.1, 1497], [2210.9, 1397],
    [2221.6, 1248], [2235.9, 1048], [2243.5, 948], [2250.7, 849],
    [2265.4, 649], [2272.8, 549], [2280.6, 450], [2297.0, 250],
    [2302.7, 150], [2310.4, 51], [2322.2, 1], [2331.2, 1]
  ],
};
