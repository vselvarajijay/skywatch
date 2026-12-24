// FAA Aircraft Characteristics Database (October 2024), ACD_Data. Each row
// contains a type name, representative length and span in metres, engine count,
// and propulsion class. Use winglet-equipped span when the FAA lists both.
// https://www.faa.gov/airports/engineering/aircraft_char_database
const aircraftTypeReference='https://www.faa.gov/airports/engineering/aircraft_char_database';
const aircraftTypeSpecs={
  "A19N": ["Airbus A319 Neo", 33.83, 35.81, 2, "jet"],
  "A20N": ["Airbus A320neo", 37.58, 35.81, 2, "jet"],
  "A21N": ["Airbus A321neo", 44.5, 35.81, 2, "jet"],
  "A310": ["Airbus A310", 46.7, 43.89, 2, "jet"],
  "A318": ["Airbus A318", 31.46, 34.11, 2, "jet"],
  "A319": ["Airbus A319", 33.83, 35.81, 2, "jet"],
  "A320": ["Airbus A320", 37.58, 35.81, 2, "jet"],
  "A321": ["Airbus A321", 44.5, 35.81, 2, "jet"],
  "A332": ["Airbus A330-200", 59.01, 60.29, 2, "jet"],
  "A333": ["Airbus A330-300", 63.7, 60.29, 2, "jet"],
  "A339": ["Airbus A330-900", 63.67, 64.01, 2, "jet"],
  "A346": ["Airbus A340-600", 75.35, 63.46, 4, "jet"],
  "A359": ["Airbus A350-900", 66.61, 64.75, 2, "jet"],
  "A35K": ["Airbus A350-1000 XWB", 73.58, 64.74, 2, "jet"],
  "A388": ["Airbus A380-800", 72.73, 79.77, 4, "jet"],
  "A5": ["ICON A5", 7.01, 10.61, 1, "light"],
  "AA1": ["Grumman American AA1", 5.88, 7.44, 1, "light"],
  "AC11": ["Rockwell Commander 112", 7.59, 10.0, 1, "light"],
  "AT76": ["ATR 72-600/212A", 27.16, 27.04, 2, "prop"],
  "B350": ["Beech Super King Air 350", 14.23, 17.65, 2, "prop"],
  "B36T": ["Beechcraft Turbine Bonanza", 8.9, 10.21, 1, "prop"],
  "B38M": ["Boeing 737 MAX 8", 39.53, 35.91, 2, "jet"],
  "B39M": ["Boeing 737 MAX 9", 42.15, 35.91, 2, "jet"],
  "B736": ["Boeing 737-600", 31.24, 35.78, 2, "jet"],
  "B737": ["Boeing 737-700", 33.62, 35.78, 2, "jet"],
  "B738": ["Boeing 737-800", 39.47, 35.78, 2, "jet"],
  "B739": ["Boeing 737-900", 42.12, 35.78, 2, "jet"],
  "B744": ["Boeing 747-400", 70.68, 59.65, 4, "jet"],
  "B748": ["Boeing 747-8", 76.26, 68.4, 4, "jet"],
  "B752": ["Boeing 757-200", 47.34, 41.09, 2, "jet"],
  "B753": ["Boeing 757-300", 54.44, 41.09, 2, "jet"],
  "B762": ["Boeing 767-200", 48.52, 47.58, 2, "jet"],
  "B763": ["Boeing 767-300", 54.96, 50.9, 2, "jet"],
  "B764": ["Boeing 767-400", 61.36, 51.91, 2, "jet"],
  "B772": ["Boeing 777-200", 63.73, 60.93, 2, "jet"],
  "B773": ["Boeing 777-300", 63.73, 60.93, 2, "jet"],
  "B77L": ["Boeing 777-200LR / 777F", 63.73, 64.65, 2, "jet"],
  "B77W": ["Boeing 777-300ER", 73.85, 64.8, 2, "jet"],
  "B788": ["Boeing 787-8 Dreamliner", 56.72, 60.14, 2, "jet"],
  "B789": ["Boeing 787-9 Dreamliner", 62.82, 60.14, 2, "jet"],
  "B78X": ["Boeing 787-10 Dreamliner", 68.31, 60.14, 2, "jet"],
  "BCS1": ["Airbus A220-100", 34.99, 35.08, 2, "jet"],
  "BCS3": ["Airbus A220-300", 38.71, 35.08, 2, "jet"],
  "BE20": ["Beech 200 Super King", 13.35, 16.61, 2, "prop"],
  "BE23": ["Beech 23 Sundowner", 7.83, 10.0, 1, "light"],
  "BE24": ["Beech 24 Sierra", 7.83, 10.0, 1, "light"],
  "BE30": ["Raytheon 300 Super King Air", 14.23, 17.65, 2, "prop"],
  "BE33": ["Beech Bonanza 33", 8.14, 10.21, 1, "light"],
  "BE35": ["Beech Bonanza 35", 7.68, 10.82, 1, "light"],
  "BE36": ["Beech Bonanza 36", 8.38, 10.21, 1, "light"],
  "BE55": ["Beech Baron 55", 8.53, 11.52, 2, "light"],
  "BE58": ["Beech 58 Baron", 9.08, 11.52, 2, "light"],
  "BE95": ["Beechcraft 95 Travel Air", 7.89, 11.52, 2, "light"],
  "BE9L": ["Beech King Air 90", 10.82, 15.33, 2, "prop"],
  "BL17": ["Bellanca Viking", 8.02, 10.42, 1, "light"],
  "BL8": ["Bellanca 8 Scout", 7.01, 11.03, 1, "light"],
  "BT36": ["Beech 36 Bonanza", 8.38, 11.52, 1, "light"],
  "C140": ["Cessna 140", 6.55, 10.15, 1, "light"],
  "C150": ["Cessna 150", 7.28, 10.12, 1, "light"],
  "C152": ["Cessna 152", 7.35, 10.12, 1, "light"],
  "C162": ["Cessna 162 Skycatcher", 6.95, 9.14, 1, "light"],
  "C17": ["Boeing C-17 Globemaster III", 53.04, 51.76, 4, "jet"],
  "C170": ["Cessna 170", 7.62, 10.97, 1, "light"],
  "C172": ["Cessna 172 Skyhawk", 8.29, 11.0, 1, "light"],
  "C177": ["Cessna 177 Cardinal", 8.32, 10.82, 1, "light"],
  "C180": ["Cessna 180 Skywagon", 7.8, 10.91, 1, "light"],
  "C182": ["Cessna Skylane 182", 8.84, 10.97, 1, "light"],
  "C185": ["Cessna 185 Skywagon", 7.8, 10.91, 1, "light"],
  "C206": ["Cessna 206 Stationair", 8.63, 10.97, 1, "light"],
  "C208": ["Cessna 208 Caravan 1", 11.46, 15.88, 1, "prop"],
  "C210": ["Cessna 210 Centurion", 8.6, 11.22, 1, "light"],
  "C25A": ["Cessna Citation CJ2", 14.54, 15.18, 2, "jet"],
  "C25B": ["Cessna Citation CJ3", 15.61, 16.25, 2, "jet"],
  "C30J": ["Lockheed Martin C-130J-30", 34.38, 40.42, 4, "prop"],
  "C310": ["Cessna 310", 9.75, 11.25, 2, "light"],
  "C320": ["Cessna 320 Skyknight", 9.75, 11.25, 2, "light"],
  "C340": ["Cessna 340", 13.2, 11.61, 2, "light"],
  "C402": ["Cessna 401/402", 11.09, 13.47, 2, "light"],
  "C414": ["Cessna Chancellor 414", 11.09, 13.47, 2, "light"],
  "C421": ["Cessna Golden Eagle 421", 11.09, 13.47, 2, "light"],
  "C425": ["Cessna 425 Corsair", 10.91, 13.47, 2, "prop"],
  "C525": ["Cessna CitationJet/CJ1", 12.98, 14.3, 2, "jet"],
  "C560": ["Cessna Citation V/Ultra/Encore", 14.9, 16.49, 2, "jet"],
  "C56X": ["Cessna Excel/XLS", 15.79, 17.16, 2, "jet"],
  "C68A": ["Cessna Citation Latitude", 18.99, 22.04, 2, "jet"],
  "C700": ["Cessna Citation Longitude", 22.31, 21.0, 2, "jet"],
  "C72R": ["Cessna 172RG Cutlass RG", 8.29, 11.0, 1, "light"],
  "C750": ["Cessna Citation X", 22.04, 19.39, 2, "jet"],
  "C77R": ["Cessna 177 Cardinal RG", 8.32, 10.82, 1, "light"],
  "C82R": ["Cessna Skylane RG", 8.84, 10.97, 1, "light"],
  "CH7A": ["Aeronca 7AC", 6.74, 10.21, 1, "light"],
  "CH7B": ["Bellanca 7GCBC Citabria", 6.74, 10.21, 1, "light"],
  "CL30": ["Bombardier Challenger 300", 20.97, 19.45, 2, "jet"],
  "CL35": ["Bombardier Challenger 350", 20.91, 21.0, 2, "jet"],
  "CL60": ["Canadair Challenger 600/601/604", 20.85, 19.6, 2, "jet"],
  "COL4": ["Lancair LC-41 Columbia 400", 7.68, 11.0, 1, "light"],
  "CRJ2": ["Canadair CRJ-200", 26.76, 20.94, 2, "jet"],
  "CRJ7": ["Canadair CRJ-700", 32.49, 23.26, 2, "jet"],
  "CRJ9": ["Canadair CRJ-900", 36.21, 24.84, 2, "jet"],
  "CRUZ": ["CZAW SportCruiser", 6.49, 8.78, 1, "light"],
  "DA40": ["Diamond Star DA40", 8.02, 11.95, 1, "light"],
  "DA42": ["Diamond Twin Star", 8.56, 13.56, 2, "light"],
  "DC3T": ["Basler BT-67", 20.67, 28.96, 2, "prop"],
  "DH8D": ["DeHavilland Canada 8/DHC8-400", 32.86, 28.44, 2, "prop"],
  "E135": ["Embraer ERJ 135 / 140", 28.47, 20.06, 2, "jet"],
  "E145": ["Embraer ERJ-145", 29.87, 20.06, 2, "jet"],
  "E170": ["Embraer 170", 29.9, 26.0, 2, "jet"],
  "E190": ["Embraer 190", 36.24, 28.71, 2, "jet"],
  "E195": ["Embraer 195", 38.65, 28.71, 2, "jet"],
  "E545": ["Embraer EMB-545 Legacy 450", 19.69, 20.24, 2, "jet"],
  "E550": ["Embraer Legacy 500 / Praetor 600", 20.73, 20.27, 2, "jet"],
  "E55P": ["Embraer Phenom 300", 15.64, 15.91, 2, "jet"],
  "E75L": ["Embraer E175 (long wing)", 32.31, 31.0, 2, "jet"],
  "E75S": ["Embraer 175 short wing", 31.67, 28.71, 2, "jet"],
  "EA50": ["Eclipse 500", 10.09, 11.37, 2, "jet"],
  "F2TH": ["Dassault Falcon 2000", 20.21, 19.32, 2, "jet"],
  "F900": ["Dassault Falcon 900", 20.21, 19.32, 3, "jet"],
  "FA7X": ["Dassault Falcon 7X", 23.2, 26.21, 3, "jet"],
  "FDCT": ["Flight Design CT", 6.61, 8.56, 1, "light"],
  "G150": ["Gulfstream G150", 17.31, 16.95, 2, "jet"],
  "G280": ["Gulfstream G280", 20.36, 19.2, 2, "jet"],
  "GA5C": ["Gulfstream Aerospace Gulfstream G7-G500", 27.79, 26.32, 2, "jet"],
  "GALX": ["IAI 1126 Galaxy/Gulfstream G200", 18.99, 17.71, 2, "jet"],
  "GL7T": ["Bombardier BD-700 Global 7500", 33.71, 31.79, 2, "jet"],
  "GLEX": ["Bombardier BD-700 Global Express", 30.3, 28.65, 2, "jet"],
  "GLF4": ["Gulfstream IV/G400", 26.91, 23.71, 2, "jet"],
  "GLF5": ["Gulfstream V", 29.38, 28.5, 2, "jet"],
  "GLF6": ["Gulfstream G650", 30.42, 30.39, 2, "jet"],
  "H25B": ["BAe HS 125/700-800/Hawker 800", 15.61, 15.67, 2, "jet"],
  "HDJT": ["Honda HA-420 HondaJet", 12.53, 12.16, 2, "jet"],
  "J328": ["Fairchild Dornier 328 Jet", 21.24, 20.97, 2, "jet"],
  "L8": ["Luscombe 8", 6.1, 10.67, 1, "light"],
  "LA4": ["Lake LA-4", 7.59, 11.58, 1, "light"],
  "M20P": ["Mooney M-20C Ranger", 8.17, 11.0, 1, "light"],
  "M20T": ["Mooney M20K Encore/M20M Bravo", 8.17, 11.0, 1, "light"],
  "MU2": ["Mitsubishi Marquise/Solitaire", 12.01, 11.95, 2, "prop"],
  "MU30": ["Mitsubishi Diamond/MU300 Diamond", 14.75, 13.26, 2, "jet"],
  "P180": ["Piaggio P-180 Avanti", 14.42, 14.02, 2, "prop"],
  "P210": ["Cessna P210 Pressurized Centurion", 8.6, 11.83, 1, "light"],
  "P28A": ["Piper Cherokee", 7.25, 10.67, 1, "light"],
  "P28B": ["Piper Turbo Dakota", 7.53, 10.67, 1, "light"],
  "P28R": ["Cherokee Arrow", 7.53, 10.79, 1, "light"],
  "P32R": ["Piper PA-32R Lance/ Saratoga SP", 8.44, 11.03, 1, "light"],
  "P46T": ["Piper Malibu Meridian", 9.02, 13.11, 1, "prop"],
  "P750": ["Pacific Aerospace P-750 Xstol", 11.83, 12.8, 1, "prop"],
  "PA11": ["Piper PA-11 Cub Special", 7.28, 10.82, 1, "light"],
  "PA18": ["Piper 18 Super Cub", 6.86, 10.76, 1, "light"],
  "PA22": ["Piper 22 Tri-Pacer", 6.25, 8.93, 1, "light"],
  "PA24": ["Piper PA-24 Comanche", 7.56, 10.97, 1, "light"],
  "PA25": ["Piper PA-25 Pawnee", 7.56, 11.03, 1, "light"],
  "PA30": ["Piper PA-30 Turbo Twin Comanche/Turbo Twin Comanche", 7.68, 11.22, 2, "light"],
  "PA32": ["Piper Cherokee Six", 8.41, 11.03, 1, "light"],
  "PA34": ["Piper PA-34 Seneca", 8.72, 11.86, 2, "light"],
  "PA38": ["Piper Tomahawk PA38", 7.04, 10.36, 1, "light"],
  "PA44": ["Piper Seminole", 8.41, 11.77, 2, "light"],
  "PA46": ["Piper Malibu", 8.81, 13.11, 1, "light"],
  "PC12": ["Pilatus PC-12", 14.42, 16.25, 1, "prop"],
  "PC24": ["Pilatus PC-24", 16.86, 17.01, 2, "jet"],
  "PRM1": ["Raytheon Premier 1/390 Premier 1", 14.02, 13.56, 2, "jet"],
  "RV12": ["Van's RV-12", 6.07, 8.17, 1, "light"],
  "S22T": ["Cirrus SR-22 Turbo", 7.92, 11.67, 1, "light"],
  "SF50": ["Cirrus Vision SF50", 9.36, 11.8, 1, "jet"],
  "SR20": ["Cirrus SR-20", 7.92, 11.67, 1, "light"],
  "SR22": ["Cirrus SR 22", 7.92, 11.67, 1, "light"],
  "T210": ["Cessna T210 Turbo Centurion", 8.6, 11.83, 1, "light"],
  "T34P": ["Beechcraft T-34 Mentor", 8.75, 10.15, 1, "light"],
  "TB20": ["Socata TB-20 Trinidad", 7.74, 9.97, 1, "light"],
  "TBM7": ["Socata TBM-700/700A", 10.64, 12.68, 1, "prop"],
  "TBM9": ["Socata TBM-900", 10.73, 12.83, 1, "prop"],
};

// Additional airframes are linked to their reference at row level. Helicopters
// use overall length with rotors turning and main rotor diameter, both in metres.
const heliportReference='https://www.caa.co.uk/publication/download/21880';
const aw139Reference='https://helicopters.leonardo.com/documents/16114711/0/Brochure%2BEnergy%2BAW139.pdf?t=1742373720091';
const rotorManual='https://www.bazl.admin.ch/dam/bazl/en/dokumente/SI/rechtliche_grundlagen_richtlinien_hilfsmittel-flugplaetze/icao_doc_9261_heliportmanual.pdf.download.pdf/icao_doc_9261_heliportmanual.pdf';
const vansReference='https://www.vansaircraft.com/wp-content/uploads/2022/10/RV-3-9-Brochure-JUL_2025.pdf';
Object.assign(aircraftTypeSpecs,{
  B38M:['Boeing 737 MAX 8',39.5,35.9,2,'jet','https://www.boeing.com/commercial/737max.html'],
  B39M:['Boeing 737 MAX 9',42.1,35.9,2,'jet','https://www.boeing.com/commercial/737max.html'],
  A139:['Leonardo AW139',16.66,13.8,2,'rotor',aw139Reference],
  EC35:['Airbus EC135',12.2,10.2,2,'rotor',heliportReference],
  EC45:['Airbus H145 (BK117 D2)',13.63,11,2,'rotor',heliportReference],
  B429:['Bell 429',13.11,10.98,2,'rotor',heliportReference],
  AS65:['Airbus AS365 Dauphin',13.68,11.93,2,'rotor',heliportReference],
  AS50:['Airbus AS350 / H125',12.94,10.69,1,'rotor','https://www.airbus.com/sites/g/files/jlcbta136/files/2025-01/master-ground-rescue-booklet-h125.pdf'],
  B06:['Bell 206 JetRanger',11.95,10.16,1,'rotor',rotorManual],
  B407:['Bell 407',12.70,10.67,1,'rotor',rotorManual],
  S76:['Sikorsky S-76',16,13.41,2,'rotor',rotorManual],
  R22:['Robinson R22',8.76,7.67,1,'rotor','https://robinsonstrapistorprod.blob.core.windows.net/uploads/assets/R22_Digital_Brochure_Final_Sept_30_255e5e2d50.pdf'],
  C27J:['Leonardo C-27J Spartan',22.7,28.7,2,'prop','https://airpower.airforce.gov.au/sites/default/files/2021-03/AP40_Air-Force-Capability-Guide-2020.pdf'],
  C82T:['Cessna Turbo Skylane RG',8.73,10.97,1,'light','https://aeroresourcesinc.com/uploads/197902-1979%20Cessna%20T182RG%20Skylane%20RG.pdf'],
  C82S:['Cessna Turbo Skylane',8.84,10.97,1,'light','https://cessna.txtav.com/en/piston/cessna-turbo-skylane'],
  GA7C:['Gulfstream G700',33.48,31.39,2,'jet','https://www.gulfstream.com/en/aircraft/gulfstream-g700'],
  P06T:['Tecnam P2006T',8.7,11.4,2,'light','https://tecnam.com/wp-content/uploads/2018/06/02_JCAB-TCDS_No.-93_P2006T_20180628.pdf'],
  AP32:['Aeroprakt A-32',6.27,9.45,1,'light','https://ulc.gov.pl/_download/ltt/ciagla_zdolnosc/2023/UL.A.00-007_2023_1.pdf'],
  EV97:['Evektor EV-97 EuroStar',5.98,8.15,1,'light','https://www.evektor.com/aircraft-technical-specification/eurostar-sl'],
  CDUS:['AutoGyro Calidus',4.78,8.4,1,'rotor','https://auto-gyro.com/wp-content/uploads/2023/03/POH_CD_3.1_EN.pdf'],
  RV10:["Van's RV-10",7.44,9.75,1,'light','https://www.myrv10.com/n104cd/why/index.html'],
  M4:['Maule M-4 Rocket',6.71,9.4,1,'light','https://en.wikipedia.org/wiki/Maule_M-4#Specifications_(M-4-210C_Rocket)'],
  M7:['Maule M-7',7.21,10.03,1,'light','https://mauleairinc.com/wp-content/uploads/2025/02/Maule-Brochure-2025-NEW.pdf'],
  CC11:['CubCrafters Sport Cub',6.93,10.44,1,'light','https://cubcrafters.com/c/wp-content/uploads/2018/11/SC10000AFM_Rev_L_-_Statement.pdf'],
  CC19:['CubCrafters XCub',7.3,10.5,1,'light','https://www.easa.europa.eu/en/downloads/44663/en'],
  LEG2:['Lancair Legacy',6.71,7.77,1,'light','https://lancair.com/wp-content/uploads/2022/04/Lancair_Legacy_Broch04.pdf'],
  GLST:['GlaStar / Sportsman',6.95,10.67,1,'light','https://www.manualslib.com/manual/2545056/Glastar-Gs-1.html?page=14'],
  ST75:['Boeing Stearman Kaydet',7.39,9.8,1,'light','https://www.militaryaviationmuseum.org/aircraft/boeing-stearman-pt-17/'],
  PTS1:['Pitts S-1 Special',4.7,5.3,1,'light','https://www.si.edu/object/pitts-s-1s-special%3Anasm_A19740186000'],
  LGEZ:['Rutan Long-EZ',5.11,7.98,1,'light','https://pimaair.org/museum-aircraft/rutan-long-ez/'],
  RISN:['Porto Risen',6.8,9,1,'light','https://www.portoaviationgroup.com/media/downloads/Risen_912-915_Data-Sheet-Risen_metrics_EU.pdf'],
  JS3E:['Jonker JS3 RES',6.86,18,1,'glider','https://www.md-flugzeugbau.de/images/manuals/md11-afm-00-001-i01-r01_js-md-3-res-powered-aircraft-flight-manual_signed.pdf'],
  EDGE:['Zivko Edge 540',6.3,7.43,1,'light','https://www.flugzeuginfo.net/acdata_php/acdata_edge540_en.php'],
  T206:['Cessna Turbo Stationair',8.6,10.97,1,'light','https://cessna.txtav.com/en/piston/cessna-turbo-stationair-hd'],
  EC30:['Airbus EC130 / H130',12.64,10.69,1,'rotor','https://www.airbus.com/sites/default/files/2025-01/master-ground-rescue-booklet-h130.pdf'],
  H500:['MD Helicopters 500',9.39,8.05,1,'rotor','https://www.mdhelicopters.com/wp-content/uploads/2023/04/MD_500E_Product_Spec.pdf'],
  RV6:["Van's RV-6",6.15,7.01,1,'light','https://data.ntsb.gov/Docket/Document/docBLOB?FileExtension=.PDF&FileName=Miscellaneous+Information+-+RV6+Specifications+from+Kit+Manufacturer%27s+Website-Master.PDF&ID=40460018'],
  RV14:["Van's RV-14",6.43,8.23,1,'light','https://www.vansaircraft.com/wp-content/uploads/2022/01/01_14.pdf'],
  PIAT:['Pipistrel Alpha Trainer',6.5,10.5,1,'light','https://www.pipistrel-aircraft.com/products/alpha-trainer/'],
  DA50:['Diamond DA50 RG',9.24,13.41,1,'light','https://www.diamondaircraft.com/en/private-owners/aircraft/da50/tech-specs/'],
  DG15:['Howard DGA-15',7.92,11.58,1,'light','https://www.museumofflight.org/exhibits-and-events/aircraft/howard-dga-15p'],
  L39:['Aero L-39 Albatros',12.13,9.46,1,'jet','https://www.mo.gov.cz/scripts/detail.php?id=6210'],
  SLG4:['Sling 4 / TSi',7.2,9.54,1,'light','https://slingaircraft.com/aircraft/sling-tsi/'],
  SLG2:['Sling 2 LSA',6.68,9.17,1,'light','https://slingaircraft.com/wp-content/uploads/wpfd/preview_files/Sling-LSA-Pilot-Operating-Handbook-Rev-3.4%280ee4791bc282b18c03ab31072ffbbecd%29.pdf'],
  EPIC:['Epic E1000',10.91,13.11,1,'prop','https://epicaircraft.com/wp-content/uploads/publications/SK05000000-Epic-E1000-Series-Maintenance-Manual-Rev.-K-compressed.pdf'],
  VR7:['Vashon Ranger R7',6.63,8.99,1,'light','https://www.vashonaircraft.com/downloads/manuals/Ranger-POH-rev4.pdf'],
  GB1:['GameBird GB1',6.9,7.7,1,'light','https://www.easa.europa.eu/en/downloads/22400/en'],
  GA8:['GippsAero GA8 Airvan',8.95,12.41,1,'light','https://www.gippsaero.com.au/ga8-airvan'],
  CH75:['Zenith CH 750',6.65,9.09,1,'light','https://zenithair.net/the-specifications-of-the-stol-ch750/'],
  J3:['Piper J-3 Cub',6.71,10.74,1,'light','https://www.univair.com/content/PIP_SM041.pdf'],
  F260:['SIAI-Marchetti SF.260',7.1,8.35,1,'light','https://volandia.it/en/velivolo/sf-260/'],
  WACF:['Waco F series',6.4,8.99,1,'light','https://pimaair.org/museum-aircraft/waco-rnf/'],
  RV4:["Van's RV-4",6.15,7.01,1,'light',vansReference],
  RV7:["Van's RV-7",6.35,7.62,1,'light',vansReference],
  RV8:["Van's RV-8",6.4,7.01,1,'light',vansReference],
  RV9:["Van's RV-9",6.22,8.53,1,'light',vansReference],
  DA62:['Diamond DA62',9.19,14.55,2,'light','https://www.airpower.gv.at/diamond-da-62/?lang=en'],
});

// Interpret the operator designator only. In particular, SkyWest and other
// regional partners use several customers' liveries. Keep those paints neutral.
// Palette references include the airlines' published fleet photography and
// https://history.southwest.com/our-stories/our-heart-livery/.
const operatorPaint={
  // Additional scheme references: Air Premia brand newsroom, ZIPAIR aircraft
  // design and China Southern company profile. Values are illustrative sRGB.
  // https://airpremia-en.campaignus.me/31
  // https://www.zipair.net/en/notification/10
  // https://csair.com/sg/en/about/gongsijianjie/
  APZ:['#f3f3f0','#192c44','#cf8a62'], CAO:['#edf0ef','#f7f6f2','#be3346'],
  CCA:['#f1f3ee','#f7f6f2','#c0364b'], CKK:['#f3f4f1','#e8edf0','#c83b49'],
  CSG:['#eef2f2','#2582af','#d64b51'], ELY:['#f2f4f5','#24558c','#71a2c4'],
  JSX:['#f3f2ef','#c9333d','#29364c'], TAI:['#f5f2ed','#cb2737','#e84c43'],
  TZP:['#f1f2ee','#768183','#8aba70'], VOS:['#eef0ef','#4a314f','#b957a0'],
  AAL:['#c4cbd0','#164b86','#e44a50'], ACA:['#f4f3ef','#19232c','#e63c43'],
  AFR:['#f2f3f5','#223569','#ed484c'], AIC:['#f8f3e9','#b22138','#cd9238'],
  AMX:['#f0f1ee','#122a4a','#e74649'], ANA:['#f1f4f5','#184497','#60badc'],
  ASA:['#f1f4f4','#154a74','#91c73e'], AAR:['#ebe9e3','#b9bab8','#d84539'],
  BAW:['#f1f3f4','#1a3b72','#d63e4b'], CAL:['#f2f0f4','#6977ac','#df8db9'],
  CPA:['#f2f4ee','#036358','#a2d2c3'], DAL:['#f0f2f4','#122e4b','#d82e49'],
  DLH:['#f3f4f2','#112744','#e9eff3'], EIN:['#edf3f1','#00846a','#85c5ae'],
  EVA:['#f5f4e9','#117351','#e89436'], FDX:['#f0f1f0','#542879','#f47d36'],
  FFT:['#f0f4ec','#1b7355','#83a58b'], FJI:['#efebe2','#2b211f','#aa9380'],
  HAL:['#f2f2ef','#602f7a','#e16b9b'], JAL:['#f6f4f0','#f3f3ee','#ca323a'],
  JBU:['#eff2f6','#203f81','#498cc8'], KAL:['#b4d9e9','#aad5ed','#df6668'],
  KLM:['#4da8da','#d5e9f1','#227fba'], MXY:['#e8f1f5','#68b3db','#294f88'],
  PAL:['#f6f4ee','#174a87','#e34644'], SAS:['#e8e9ea','#263f85','#c4c7d5'],
  SIA:['#f8f4e6','#203456','#d5ab4c'], SWA:['#3653a3','#d73d43','#fbc644'],
  UAE:['#f3f1eb','#d83f42','#3b8d62'], UAL:['#f1f2ee','#204c93','#62a9e0'],
  UPS:['#efeeea','#4b342b','#d4a548'], VIR:['#dbdce0','#bb2440','#f2eff0'],
  VOI:['#eeeff0','#4a314f','#b957a0'], WJA:['#f3f3e9','#154f64','#36adab'],
};
const neutralAircraftPaint={body:'#d6dde0',tail:'#81909c',accent:'#aebec8',known:false};
const highWingTypes=new Set('C140 C150 C152 C162 C170 C172 C72R C177 C77R C180 C182 C185 C82R C82S C82T C206 C208 C210 C337 P210 T206 T210 L8 CH7A CH7B BL8 PA11 PA18 PA22 FDCT MU2 DH8D AT76 DG15 VR7 GA8 CH75 PIAT J3 CC11 CC19 GLST AP32 M4 M7 P06T C17 C27J C30J J328 A5 LA4'.split(' '));
const wingJets=new Set('A19N A318 A319 A320 A20N A321 A21N A310 A332 A333 A339 A346 A359 A35K A388 BCS1 BCS3 B736 B737 B738 B739 B38M B39M B744 B748 B752 B753 B762 B763 B764 B772 B773 B77L B77W B788 B789 B78X E170 E75L E75S E190 E195 C17 HDJT J328'.split(' '));
const cargoOperators=new Set('ABX CAO CKK CKS CSG FDX UPS'.split(' '));
const knownFreighters=new Set(['B-18777','B-18778']);
const aircraftEngineFamilies={
  A139:['Pratt & Whitney Canada PT6C-67C',aw139Reference],
  A359:['Rolls-Royce Trent XWB-84','https://www.lufthansa.com/content/dam/lh/images/local_variations/seatmaps/en/202412_A359_Allegris_vkt.pdf'],
  B38M:['CFM International LEAP-1B','https://www.boeing.com/commercial/737max.html'],
  B39M:['CFM International LEAP-1B','https://www.boeing.com/commercial/737max.html'],
};
const cfm56Reference='https://www.cfmaeroengines.com/wp-content/uploads/2017/08/FICHES_CFM56_170x260H-v8.pdf';
const leapReference='https://www.cfmaeroengines.com/leap';
const xwbReference='https://www.rolls-royce.com/~/media/Files/R/Rolls-Royce/documents/civil-aerospace-downloads/High-Res-posters/High-Res-poster_Trent-XWB.pdf';
const ge90Reference='https://www.geaerospace.com/news/press-releases/commercial-engines/ge90-115b-fan-completing-blade-testing-schedule-first-engine-test';
const gtfReference='https://www.mtu.de/fileadmin/EN/5_Investors/7_Financial_Reports/PDFs/2017_12_12_Investor_Day_Presentation.pdf';
// Match the identified engine family so different fits on the same airframe
// can have different nacelles. Fan diameters are manufacturer figures in inches.
const aircraftFanSpecs=[
  {match:/LEAP[- ]?1B/i,inches:69,source:leapReference},
  {match:/LEAP[- ]?1A/i,inches:78,source:leapReference},
  {match:/CFM56[- ]?7B/i,inches:61,source:cfm56Reference},
  {match:/TRENT[- ]?XWB/i,inches:118,source:xwbReference},
  {match:/GE90[- ]?11[05]B/i,inches:128,source:ge90Reference},
  {match:/PW11\d\dG/i,inches:81,source:gtfReference},
  {match:/PW15\d\dG/i,inches:73,source:gtfReference},
];
// Family options remain explicit where the type designator permits more than
// one installation. A matching registration record can then supply the variant.
function setEngineFamilies(types,engine,source){
  for(const type of types.split(' '))aircraftEngineFamilies[type]=[engine,source];
}
setEngineFamilies('B736 B737 B738 B739','CFM International CFM56-7B',cfm56Reference);
setEngineFamilies('A35K','Rolls-Royce Trent XWB-97',xwbReference);
setEngineFamilies('B788 B789 B78X','GEnx-1B or Trent 1000','https://www.easa.europa.eu/en/downloads/7302/en');
setEngineFamilies('A319 A320 A321','CFM56 or IAE V2500','https://downloads.regulations.gov/FAA-2024-1685-0005/attachment_2.pdf');
setEngineFamilies('A19N A20N A21N','LEAP-1A or PW1100G','https://downloads.regulations.gov/FAA-2024-1685-0005/attachment_2.pdf');
setEngineFamilies('A388','Trent 900 or GP7200','https://www.airbus.com/sites/default/files/2025-01/airbus-a380-facts-and-figures-february-2022.pdf');
setEngineFamilies('B77W','GE90-115B',ge90Reference);
setEngineFamilies('B77L','General Electric GE90','https://www.geaerospace.com/commercial/aircraft-engines/ge90');
setEngineFamilies('BCS1 BCS3','Pratt & Whitney PW1500G','https://www.prattwhitney.com/en/products/commercial-engines/gtf');
setEngineFamilies('GA7C','Rolls-Royce Pearl 700','https://www.gulfstream.com/en/aircraft/gulfstream-g700');
const maxTailReport='https://data.ntsb.gov/carol-repgen/api/Aviation/ReportMain/GenerateNewestReport//194491/pdf';

// Seat blocks describe concept geometry. The two operator examples reproduce
// the section arrangement, with regularised rows. Partial rows, monuments and
// airline refits mean the visual seat tally is unsuitable for a capacity figure.
const operatorCabins={
  AMX_B38M:{kind:'passenger',decks:1,blocks:[3,3],rows:29,
    sections:[{label:'Clase Premier',blocks:[2,2],rows:4},{label:'Economy',blocks:[3,3],rows:25}],
    source:'https://www.aerolopa.com/am-7m8'},
  DLH_A359:{kind:'passenger',decks:1,blocks:[3,3,3],rows:36,
    sections:[{label:'Business',blocks:[2,2,2],rows:8},{label:'Premium economy',blocks:[2,3,2],rows:3},
      {label:'Economy',blocks:[3,3,3],rows:25}],
    source:'https://www.lufthansa.com/content/dam/lh/documents/discover-lufthansa/lufthansa-fleet/35a/201812_A359_48-21-224B.pdf'},
};
function aircraftCabin(type,operator,cargo,length){
  if(cargo)return {kind:'cargo',decks:1,blocks:[],rows:0};
  if(operatorCabins[operator+'_'+type])return operatorCabins[operator+'_'+type];
  if(!operator || operator==='CFC' || type==='B77L' || type==='B748')return null;
  let blocks;
  if(/^A38|^B77/.test(type))blocks=[3,4,3];
  else if(/^A35|^B78/.test(type))blocks=[3,3,3];
  else if(/^A3(10|3|4)/.test(type))blocks=[2,4,2];
  else if(/^B76/.test(type))blocks=[2,3,2];
  else if(/^BCS/.test(type))blocks=[2,3];
  else if(/^A(19|20|21|31[89]|32[01])|^B(3[89]M|73|75)/.test(type))blocks=[3,3];
  else if(/^E(17|19|75)|^CRJ|^DH8|^AT7/.test(type))blocks=[2,2];
  else if(/^E(135|145)$|^J328$/.test(type))blocks=[1,2];
  if(!blocks)return null;
  return {kind:'passenger',decks:type==='A388'?2:1,blocks,rows:Math.max(5,Math.round((length-9)*.85))};
}

const airframeOperators=new WeakMap();
function airframeOperator(segment,seconds){
  const observed=flightOperatorAt(segment,seconds);
  if(observed)return observed;
  // A temporarily blank flight ID retains the single operator recorded for this
  // segment. Conflicting operators and registrations used as callsigns stay neutral.
  if(!airframeOperators.has(segment)){
    const operators=new Set((segment.callsigns??[]).map(([,call])=>operatorFromCallsign(call,segment.reg)).filter(Boolean));
    airframeOperators.set(segment,operators.size===1?[...operators][0]:null);
  }
  return airframeOperators.get(segment);
}
const aircraftProfileCache=new WeakMap();
function getAircraftProfile(segment,seconds=time){
  const operator=airframeOperator(segment,seconds);
  const operatorCode=operator?.code??'';
  const last=aircraftProfileCache.get(segment);
  if(last && last.operatorCode===operatorCode)return last;
  const registry=lookupAircraftRegistry(segment);
  const service=lookupCoastGuardAirframe(segment);
  const type=segment.type || registry?.type || service?.type || '';
  const spec=service?.spec || (Object.hasOwn(aircraftTypeSpecs,type)?aircraftTypeSpecs[type]:null);
  const rotorClass=registry?.rotorClass || (segment.category==='A7'?'Rotorcraft':null);
  const [name,length,span,engines,family,source=aircraftTypeReference]=spec ||
    [registry?.model || rotorClass || (type?'Aircraft type '+type:'Unidentified aircraft'),12,14,registry?.engines??null,rotorClass?'rotor':'unknown',null];
  const aircraftClass=family==='rotor'?(type==='CDUS'?'Gyroplane':spec?'Helicopter':rotorClass):null;
  const cargo=cargoOperators.has(operatorCode) || knownFreighters.has(segment.reg) || ['C17','C30J','C27J'].includes(type);
  const paint=service?.paint || operatorPaint[operatorCode];
  const livery=paint?{body:paint[0],tail:paint[1],accent:paint[2],known:true}:neutralAircraftPaint;
  // Width and ground datum guide the model mesh. Only length/span are published figures.
  let width,groundHeight,mount;
  if(family==='jet'){
    if(/^B77/.test(type))width=6.2;
    else if(/^B74/.test(type))width=6.5;
    else if(/^B78|^A3(3|4)/.test(type))width=5.65;
    else if(/^A35/.test(type))width=5.96;
    else if(type==='A388')width=7.14;
    else if(/^B76/.test(type))width=5.03;
    else if(/^A3(1[89]|2)|^A(19|20|21)N/.test(type))width=3.95;
    else if(/^B(3[89]M|73|75)/.test(type))width=3.76;
    else if(/^E(17|75)|^BCS/.test(type))width=3.15;
    else width=clamp(length*.083,1.5,5.8);
    groundHeight=width*.77;
    mount=engines===3?'mixed':wingJets.has(type)?'wing':'rear';
  }else{
    width=clamp(length*.15,1.08,4.7);
    groundHeight=family==='rotor'?1.2:Math.max(1.05,width*.92);
    mount=family==='rotor'?'rotor':family==='unknown'?'unknown':engines>1?'wing':
      ['LA4','A5','LGEZ'].includes(type)?'rear':'nose';
    if(type==='CDUS')mount='rear';
    if(family==='glider')mount='none';
  }
  let engine=service?.engine || aircraftEngineFamilies[type]?.[0] || (spec?{jet:'Jet',prop:'Turboprop',light:'Piston',rotor:['R22','CDUS'].includes(type)?'Piston':'Turboshaft',glider:'Retractable electric motor'}[family]:null);
  let engineSource=aircraftEngineFamilies[type]?.[1]??source;
  let engineBasis='Type reference';
  if(registry?.engine){
    engine=registry.engine;engineSource=registry.engineSource;engineBasis=registry.engineBasis;
  }else if(type==='B38M' && segment.reg==='XA-MAQ'){
    engine='CFM International LEAP-1B28';engineSource=maxTailReport;engineBasis='Registration record · 2024';
  }
  const fan=engine && !engine.includes(' or ')?aircraftFanSpecs.find(spec=>spec.match.test(engine)):null;
  const profile={type,name,known:Boolean(spec),family,aircraftClass,length,span,width,groundHeight,engines,engine,engineSource,engineBasis,mount,fan,
    wing:highWingTypes.has(type)?'high':'low',cabin:spec && family!=='rotor'?aircraftCabin(type,operatorCode,cargo,length):null,
    operatorCode,operatorName:operator?.name??'',livery,source};
  aircraftProfileCache.set(segment,profile);
  return profile;
}
