import type { HistoryEvent, HistoryEventKind } from '../types';

/**
 * The storyline shown on the History timeline: a curated list of key moments in the oil & gas
 * industry. Dates, places and figures are the commonly cited ones (see each `url`); production
 * numbers on the map come from public/data/history.json, not from this file.
 */
export const EVENT_KIND_LABELS: Record<HistoryEventKind, string> = {
  discovery: 'Discovery',
  technology: 'Technology',
  industry: 'Industry',
  geopolitics: 'Geopolitics',
  market: 'Market',
  disaster: 'Disaster',
};

export const EVENT_KIND_COLORS: Record<HistoryEventKind, string> = {
  discovery: '#f5a524',
  technology: '#38bdf8',
  industry: '#a78bfa',
  geopolitics: '#f87171',
  market: '#4ade80',
  disaster: '#fb7185',
};

const W = 'https://en.wikipedia.org/wiki/';

export const HISTORY_EVENTS: HistoryEvent[] = [
  {
    id: 'bibi-heybat-1846', year: 1846, kind: 'technology', title: 'First oil well drilled at Bibi-Heybat', place: 'Baku, Russian Empire (Azerbaijan)',
    lon: 49.80, lat: 40.31, zoom: 7,
    text: 'A 21 m well drilled by percussion at Bibi-Heybat on the Absheron peninsula is usually cited as the first oil well drilled rather than dug – more than a decade before Drake. Oil had been collected from hand-dug pits around Baku for centuries.',
    url: `${W}Bibi-Heybat`,
  },
  {
    id: 'lukasiewicz-1853', year: 1853, kind: 'technology', title: 'Kerosene lamp and the first oil mine in Galicia', place: 'Lviv and Bóbrka, Austrian Galicia (Poland/Ukraine)',
    lon: 21.63, lat: 49.62, zoom: 6,
    text: 'Pharmacist Ignacy Łukasiewicz distils kerosene from seep oil and lights a Lviv hospital with his new lamp in 1853. The following year he opens the Bóbrka oil mine, the first in continental Europe, creating the first mass market for petroleum: lamp oil.',
    url: `${W}Ignacy_%C5%81ukasiewicz`,
  },
  {
    id: 'romania-1857', year: 1857, kind: 'industry', title: 'Romania records the world\'s first official oil output', place: 'Ploiești, Wallachia (Romania)',
    lon: 26.02, lat: 44.94, zoom: 6,
    text: 'Romania reports 275 tonnes of crude in 1857 – the first country in international statistics. A refinery opens near Ploiești and Bucharest becomes the first city lit by kerosene street lamps.',
    url: `${W}Petroleum_industry_in_Romania`,
  },
  {
    id: 'oil-springs-1858', year: 1858, kind: 'discovery', title: 'Oil Springs, Ontario: North America\'s first commercial well', place: 'Oil Springs, Canada West (Ontario)',
    lon: -82.12, lat: 42.78, zoom: 6,
    text: 'James Miller Williams digs a well into an asphalt bed at Oil Springs and strikes free oil, then refines it into lamp oil – a year ahead of Pennsylvania. The nearby Petrolia field soon exports drillers ("the foreign drillers") around the world.',
    url: `${W}Oil_Springs,_Ontario`,
  },
  {
    id: 'drake-1859', year: 1859, kind: 'discovery', title: 'Drake Well: the modern oil industry begins', place: 'Titusville, Pennsylvania, USA',
    lon: -79.66, lat: 41.61, zoom: 6,
    text: 'On 27 August 1859 Edwin Drake\'s well, drilled to 21 m with a steam engine and cased with iron pipe, finds oil for the Seneca Oil Company. The Pennsylvania oil rush follows; by 1860 the United States produces half a million barrels a year.',
    url: `${W}Drake_Well`,
  },
  {
    id: 'standard-oil-1870', year: 1870, kind: 'industry', title: 'Standard Oil founded', place: 'Cleveland, Ohio, USA',
    lon: -81.69, lat: 41.50, zoom: 5,
    text: 'John D. Rockefeller incorporates Standard Oil on 10 January 1870. Through refining scale, secret railway rebates and pipelines it controls about 90 % of US refining within a decade – the template for the integrated oil major.',
    url: `${W}Standard_Oil`,
  },
  {
    id: 'baku-nobel-1875', year: 1875, kind: 'industry', title: 'The Nobel brothers build the Baku industry', place: 'Baku, Russian Empire (Azerbaijan)',
    lon: 49.87, lat: 40.40, zoom: 7,
    text: 'After Russia auctions the Baku fields in 1872, Robert and Ludvig Nobel buy a refinery in 1875 and build Branobel into Russia\'s largest oil company. Their Zoroaster (1878) is the world\'s first purpose-built oil tanker; by 1883 a railway links Baku to Batumi on the Black Sea.',
    url: `${W}Branobel`,
  },
  {
    id: 'telaga-said-1885', year: 1885, kind: 'discovery', title: 'Telaga Said: Royal Dutch is born in Sumatra', place: 'Pangkalan Brandan, North Sumatra, Dutch East Indies',
    lon: 98.27, lat: 4.03, zoom: 6,
    text: 'Tobacco planter Aeilko Zijlker strikes oil at Telaga Said in 1885. The concession becomes the Royal Dutch Petroleum Company (1890), which merges with Shell Transport & Trading in 1907 to form Royal Dutch Shell.',
    url: `${W}Royal_Dutch_Shell`,
  },
  {
    id: 'murex-1892', year: 1892, kind: 'technology', title: 'The Murex: first tanker through Suez', place: 'Suez Canal, Egypt',
    lon: 32.30, lat: 31.26, zoom: 5,
    text: 'Marcus Samuel\'s tanker Murex is the first allowed through the Suez Canal, carrying Russian kerosene to Asia and breaking Standard Oil\'s grip on the Far East. His trading house becomes the Shell Transport and Trading Company in 1897.',
    url: `${W}Murex_(1892_ship)`,
  },
  {
    id: 'summerland-1896', year: 1896, kind: 'technology', title: 'First offshore wells, drilled from piers', place: 'Summerland, California, USA',
    lon: -119.60, lat: 34.42, zoom: 7,
    text: 'Wells drilled from wooden piers reaching 400 m into the Pacific at Summerland are the first to produce oil from beneath the sea. Offshore drilling out of sight of land would take another 50 years.',
    url: `${W}Summerland_Oil_Field`,
  },
  {
    id: 'baku-peak-1901', year: 1901, kind: 'market', title: 'Russia produces half the world\'s oil', place: 'Baku, Russian Empire (Azerbaijan)',
    lon: 49.87, lat: 40.40, zoom: 6,
    text: 'Baku\'s output peaks at 11.6 million tonnes in 1901 – more than the United States and about half of world production. Strikes, the 1905 revolution and ethnic violence then set the Russian industry back for two decades.',
    url: `${W}Petroleum_industry_in_Azerbaijan`,
  },
  {
    id: 'spindletop-1901', year: 1901, kind: 'discovery', title: 'Spindletop gusher opens the Texas oil age', place: 'Beaumont, Texas, USA',
    lon: -94.08, lat: 30.03, zoom: 6,
    text: 'On 10 January 1901 the Lucas gusher at Spindletop blows out at an estimated 100 000 barrels a day, more than all other US wells combined. Gulf Oil, Texaco and Humble (Exxon) grow out of the boom and oil becomes fuel, not just lamp oil.',
    url: `${W}Spindletop`,
  },
  {
    id: 'masjed-soleyman-1908', year: 1908, kind: 'discovery', title: 'First oil in the Middle East', place: 'Masjed Soleyman, Persia (Iran)',
    lon: 49.30, lat: 31.94, zoom: 6,
    text: 'After seven years of searching, William Knox D\'Arcy\'s team strikes oil at Masjed Soleyman on 26 May 1908. The Anglo-Persian Oil Company (later BP) is founded in 1909 and the Abadan refinery becomes the world\'s largest.',
    url: `${W}Masjed_Soleyman`, fieldId: 'me-field-masjed-soleyman',
  },
  {
    id: 'golden-lane-1910', year: 1910, kind: 'discovery', title: 'Mexico\'s Golden Lane', place: 'Potrero del Llano, Veracruz, Mexico',
    lon: -97.75, lat: 21.03, zoom: 6,
    text: 'Potrero del Llano No. 4 blows out at 100 000 barrels a day in December 1910, revealing the Faja de Oro reef trend. Mexico becomes the world\'s second-largest producer by 1921 before the wells water out.',
    url: `${W}Golden_Lane`,
  },
  {
    id: 'standard-breakup-1911', year: 1911, kind: 'geopolitics', title: 'US Supreme Court breaks up Standard Oil', place: 'Washington, D.C., USA',
    lon: -77.04, lat: 38.90, zoom: 4,
    text: 'On 15 May 1911 the Supreme Court orders Standard Oil dissolved into 34 companies under the Sherman Antitrust Act. The pieces become Exxon, Mobil, Chevron, Amoco, Conoco and others – several of today\'s majors.',
    url: `${W}Standard_Oil_Co._of_New_Jersey_v._United_States`,
  },
  {
    id: 'barroso-1922', year: 1922, kind: 'discovery', title: 'Los Barrosos No. 2 blowout starts Venezuela\'s boom', place: 'Cabimas, Lake Maracaibo, Venezuela',
    lon: -71.44, lat: 10.40, zoom: 6,
    text: 'Shell\'s Barroso No. 2 well at La Rosa blows out on 14 December 1922, flowing 100 000 barrels a day for nine days. Lake Maracaibo makes Venezuela the world\'s second-largest producer and largest exporter by 1929.',
    url: `${W}Bol%C3%ADvar_Coastal_Field`,
  },
  {
    id: 'kirkuk-1927', year: 1927, kind: 'discovery', title: 'Baba Gurgur: Kirkuk discovered', place: 'Kirkuk, Iraq',
    lon: 44.36, lat: 35.52, zoom: 6,
    text: 'The Turkish Petroleum Company strikes oil at Baba Gurgur on 15 October 1927; the gusher runs uncontrolled for days. Kirkuk makes Iraq an oil state and the Red Line Agreement of 1928 divides the former Ottoman lands between the majors.',
    url: `${W}Baba_Gurgur`, fieldId: 'me-field-kirkuk',
  },
  {
    id: 'achnacarry-1928', year: 1928, kind: 'geopolitics', title: 'The Achnacarry "As-Is" agreement', place: 'Achnacarry Castle, Scotland',
    lon: -4.98, lat: 56.93, zoom: 4,
    text: 'Facing a glut, the heads of Standard Oil of New Jersey, Royal Dutch Shell and Anglo-Persian meet at Achnacarry in September 1928 and agree to freeze market shares and fix prices on a Gulf of Mexico basis – the start of the "Seven Sisters" era.',
    url: `${W}Achnacarry_Agreement`,
  },
  {
    id: 'east-texas-1930', year: 1930, kind: 'discovery', title: 'East Texas: the giant that crashed the price', place: 'Kilgore, Texas, USA',
    lon: -94.87, lat: 32.39, zoom: 6,
    text: 'Wildcatter "Dad" Joiner\'s Daisy Bradford No. 3 finds the East Texas field on 3 October 1930 – the largest in the lower 48. Unrestrained drilling pushes oil to 10 cents a barrel until Texas imposes martial law and the Railroad Commission begins prorationing output.',
    url: `${W}East_Texas_Oil_Field`,
  },
  {
    id: 'bahrain-1932', year: 1932, kind: 'discovery', title: 'First oil on the Arabian side of the Gulf', place: 'Jebel Dukhan, Bahrain',
    lon: 50.55, lat: 26.03, zoom: 7,
    text: 'Standard Oil of California finds oil at Jebel Dukhan on 1 June 1932 – modest in volume but proof that the Arabian shore of the Gulf holds oil. It leads directly to Socal\'s Saudi concession the following year.',
    url: `${W}Bahrain_Petroleum_Company`,
  },
  {
    id: 'dammam-1938', year: 1938, kind: 'discovery', title: 'Dammam No. 7: Saudi Arabia strikes oil', place: 'Dhahran, Saudi Arabia',
    lon: 50.10, lat: 26.37, zoom: 6,
    text: 'After six dry or disappointing wells, Dammam No. 7 flows 1 500 barrels a day on 4 March 1938 from the Arab Zone limestone. The California-Arabian Standard Oil Company becomes Aramco; Saudi Arabia will hold the world\'s largest reserves.',
    url: `${W}Dammam_No._7`,
  },
  {
    id: 'burgan-1938', year: 1938, kind: 'discovery', title: 'Burgan, the world\'s second-largest oil field', place: 'Burgan, Kuwait',
    lon: 47.95, lat: 29.00, zoom: 7,
    text: 'The Kuwait Oil Company (Gulf and Anglo-Persian) strikes oil at Burgan No. 1 on 23 February 1938. Development waits for the war; production begins in 1946 and Kuwait becomes the Middle East\'s largest producer by the mid-1950s.',
    url: `${W}Burgan_field`, fieldId: 'me-field-greater-burgan',
  },
  {
    id: 'mexico-1938', year: 1938, kind: 'geopolitics', title: 'Mexico nationalises its oil industry', place: 'Mexico City, Mexico',
    lon: -99.13, lat: 19.43, zoom: 5,
    text: 'On 18 March 1938 President Lázaro Cárdenas expropriates the foreign oil companies and creates Pemex – the first major nationalisation in a producing country and a precedent for the resource nationalism of the 1950s–70s.',
    url: `${W}Mexican_oil_expropriation`,
  },
  {
    id: 'kermac-1947', year: 1947, kind: 'technology', title: 'First well out of sight of land', place: 'Ship Shoal, Gulf of Mexico, USA',
    lon: -91.10, lat: 28.80, zoom: 6,
    text: 'Kerr-McGee\'s Kermac No. 16 finds oil 17 km off the Louisiana coast in 1947, drilled from a small platform with a converted navy barge as tender. The offshore industry – platforms, supply boats, later semi-submersibles – starts here.',
    url: `${W}Kerr-McGee`,
  },
  {
    id: 'ghawar-1948', year: 1948, kind: 'discovery', title: 'Ghawar: the largest oil field ever found', place: 'Al-Ahsa, Saudi Arabia',
    lon: 49.40, lat: 25.40, zoom: 6,
    text: 'Aramco\'s Ain Dar No. 1 proves the 280 km long Ghawar structure in 1948. On stream from 1951, Ghawar has produced more than 60 billion barrels and for decades supplied more than half of Saudi output.',
    url: `${W}Ghawar_Field`, fieldId: 'me-field-ghawar',
  },
  {
    id: 'iran-1951', year: 1951, kind: 'geopolitics', title: 'Iran nationalises Anglo-Iranian', place: 'Tehran, Iran',
    lon: 51.39, lat: 35.69, zoom: 5,
    text: 'Prime Minister Mohammad Mosaddegh\'s government nationalises the Anglo-Iranian Oil Company in 1951. A Western boycott halts Iranian exports until the 1953 coup; a consortium of majors then takes over and BP\'s monopoly ends.',
    url: `${W}Nationalization_of_the_Iranian_oil_industry`,
  },
  {
    id: 'hassi-messaoud-1956', year: 1956, kind: 'discovery', title: 'Hassi Messaoud and the Suez Crisis', place: 'Hassi Messaoud, Algeria',
    lon: 6.07, lat: 31.68, zoom: 6,
    text: 'French companies find the giant Hassi Messaoud field in the Sahara in 1956, the same year the Suez Crisis closes the canal and shows Europe how exposed it is to Middle East supply routes. North Africa becomes Europe\'s nearby oil province.',
    url: `${W}Hassi_Messaoud_oil_field`, fieldId: 'af-field-hassi-messaoud',
  },
  {
    id: 'groningen-1959', year: 1959, kind: 'discovery', title: 'Groningen: Europe\'s giant gas field', place: 'Slochteren, Netherlands',
    lon: 6.80, lat: 53.22, zoom: 6,
    text: 'The Slochteren-1 well finds gas on 22 July 1959; the field turns out to hold some 2 800 billion m³, among the largest in the world. It converts the Netherlands and its neighbours to gas and triggers the search for gas under the North Sea.',
    url: `${W}Groningen_gas_field`, fieldId: 'eu-field-groningen',
  },
  {
    id: 'daqing-1959', year: 1959, kind: 'discovery', title: 'Daqing makes China an oil producer', place: 'Daqing, Heilongjiang, China',
    lon: 125.00, lat: 46.60, zoom: 5,
    text: 'The Songji-3 well discovers the Daqing field in September 1959. Developed at a forced pace during the Great Leap Forward, Daqing produced a million barrels a day for 27 years and made China self-sufficient in oil until the 1990s.',
    url: `${W}Daqing_Field`, fieldId: 'asia-field-daqing',
  },
  {
    id: 'opec-1960', year: 1960, kind: 'geopolitics', title: 'OPEC founded in Baghdad', place: 'Baghdad, Iraq',
    lon: 44.37, lat: 33.31, zoom: 4,
    text: 'After the majors cut posted prices without consultation, Iran, Iraq, Kuwait, Saudi Arabia and Venezuela found the Organization of the Petroleum Exporting Countries on 14 September 1960 to defend their revenue.',
    url: `${W}OPEC`,
  },
  {
    id: 'west-sole-1965', year: 1965, kind: 'discovery', title: 'First North Sea gas: West Sole', place: 'Southern North Sea, UK',
    lon: 1.15, lat: 53.70, zoom: 6,
    text: 'BP\'s rig Sea Gem finds gas at West Sole in September 1965, the first commercial discovery in the UK North Sea. Three months later the Sea Gem capsizes with the loss of 13 lives – the first of the North Sea\'s hard lessons.',
    url: `${W}West_Sole_gas_field`, fieldId: 'uk-field-west-sole',
  },
  {
    id: 'samotlor-1965', year: 1965, kind: 'discovery', title: 'Samotlor and the West Siberian oil province', place: 'Nizhnevartovsk, West Siberia, USSR',
    lon: 76.60, lat: 61.10, zoom: 5,
    text: 'Soviet geologists find Samotlor under a swamp lake in 1965 – the largest field in the USSR. West Siberia lifts Soviet production past the United States in the 1970s and Samotlor alone peaks at over 3 million barrels a day in 1980.',
    url: `${W}Samotlor_Field`,
  },
  {
    id: 'prudhoe-1968', year: 1968, kind: 'discovery', title: 'Prudhoe Bay, North America\'s largest field', place: 'North Slope, Alaska, USA',
    lon: -148.40, lat: 70.30, zoom: 5,
    text: 'ARCO and Humble confirm Prudhoe Bay in March 1968: some 25 billion barrels in place. The 1 300 km Trans-Alaska Pipeline, finished in 1977, carries up to 2 million barrels a day south to Valdez.',
    url: `${W}Prudhoe_Bay_Oil_Field`, fieldId: 'us-field-prudhoe-bay',
  },
  {
    id: 'ekofisk-1969', year: 1969, kind: 'discovery', title: 'Ekofisk: Norway becomes an oil nation', place: 'Ekofisk, Norwegian North Sea',
    lon: 3.21, lat: 56.55, zoom: 6,
    text: 'Phillips Petroleum\'s Ocean Viking finds Ekofisk with well 2/4-2, announced on 23 December 1969 – the first giant in the North Sea. Production starts in 1971 and Norway builds a state-led model with Statoil, licensing rounds and later the oil fund.',
    url: `${W}Ekofisk_oil_field`, fieldId: 'no-field-43506',
  },
  {
    id: 'forties-1970', year: 1970, kind: 'discovery', title: 'Forties and Brent: the UK\'s giants', place: 'Forties, UK North Sea',
    lon: 0.97, lat: 57.72, zoom: 6,
    text: 'BP finds Forties in October 1970 and Shell/Esso find Brent in 1971 – the two largest UK fields. First oil flows in 1975 and the UK is a net exporter by 1981; Brent crude becomes the global price benchmark.',
    url: `${W}Forties_Oil_Field`, fieldId: 'uk-field-forties',
  },
  {
    id: 'embargo-1973', year: 1973, kind: 'market', title: 'The 1973 oil embargo', place: 'Kuwait City, Kuwait',
    lon: 47.98, lat: 29.37, zoom: 4,
    text: 'During the October War the Gulf OPEC states raise prices unilaterally and OAPEC, meeting in Kuwait on 17 October 1973, cuts output and embargoes the United States and the Netherlands. Oil goes from $3 to $12 a barrel; the producing countries take control of pricing and, soon, of the concessions.',
    url: `${W}1973_oil_crisis`,
  },
  {
    id: 'cantarell-1976', year: 1976, kind: 'discovery', title: 'Cantarell, found by a fisherman\'s complaint', place: 'Bay of Campeche, Mexico',
    lon: -92.20, lat: 19.40, zoom: 6,
    text: 'Fisherman Rudesindo Cantarell complained for years about oil slicks fouling his nets; Pemex drills in 1976 and finds a supergiant. Cantarell peaks at 2.1 million barrels a day in 2004 with the help of nitrogen injection, then declines steeply.',
    url: `${W}Cantarell_Field`,
  },
  {
    id: 'iran-1979', year: 1979, kind: 'market', title: 'Iranian Revolution: the second oil shock', place: 'Tehran, Iran',
    lon: 51.39, lat: 35.69, zoom: 4,
    text: 'Strikes and revolution cut Iranian exports from late 1978 and the Iran–Iraq war follows in 1980. Prices more than double to around $39; demand destruction, North Sea and Alaskan supply and fuel switching set up the glut of the 1980s.',
    url: `${W}1979_oil_crisis`,
  },
  {
    id: 'price-collapse-1986', year: 1986, kind: 'market', title: 'Saudi Arabia abandons the swing-producer role', place: 'Riyadh, Saudi Arabia',
    lon: 46.72, lat: 24.69, zoom: 4,
    text: 'Having cut output to 2 million barrels a day to defend prices while others cheated, Saudi Arabia switches to netback pricing and opens the taps in late 1985. Oil falls from about $30 to under $10 in 1986, hitting the Soviet Union, Texas and the North Sea alike.',
    url: `${W}1980s_oil_glut`,
  },
  {
    id: 'piper-alpha-1988', year: 1988, kind: 'disaster', title: 'Piper Alpha', place: 'Piper field, UK North Sea',
    lon: 0.25, lat: 58.46, zoom: 6,
    text: 'On 6 July 1988 a gas leak on Occidental\'s Piper Alpha platform explodes and the platform is destroyed; 167 men die. The Cullen Inquiry rewrites offshore safety regulation worldwide, introducing the goal-setting "safety case" regime.',
    url: `${W}Piper_Alpha`,
  },
  {
    id: 'gulf-war-1990', year: 1990, kind: 'geopolitics', title: 'Iraq invades Kuwait', place: 'Kuwait City, Kuwait',
    lon: 47.98, lat: 29.37, zoom: 5,
    text: 'Iraq occupies Kuwait on 2 August 1990, removing 4 million barrels a day from the market. Retreating Iraqi forces set some 700 wells on fire in February 1991; the last is capped in November after one of the largest firefighting operations ever.',
    url: `${W}Kuwaiti_oil_fires`,
  },
  {
    id: 'ussr-1991', year: 1991, kind: 'geopolitics', title: 'The Soviet Union collapses', place: 'Moscow, Russia',
    lon: 37.62, lat: 55.75, zoom: 3,
    text: 'The USSR, the world\'s largest oil producer in the 1980s, dissolves in December 1991. Russian output falls by almost half by 1996 as investment stops and fields are privatised; the Caspian states open to Western companies.',
    url: `${W}Dissolution_of_the_Soviet_Union`,
  },
  {
    id: 'kashagan-2000', year: 2000, kind: 'discovery', title: 'Kashagan: the biggest find in 30 years', place: 'North Caspian Sea, Kazakhstan',
    lon: 51.40, lat: 46.20, zoom: 6,
    text: 'The Kashagan East-1 well confirms a 13-billion-barrel field under the shallow, freezing North Caspian in July 2000 – the largest discovery since Prudhoe Bay. High pressure and sour gas delay production until 2016 at a cost of more than $50 billion.',
    url: `${W}Kashagan_Field`, fieldId: 'cis-field-kashagan',
  },
  {
    id: 'tupi-2006', year: 2006, kind: 'discovery', title: 'Tupi (Lula): Brazil\'s pre-salt', place: 'Santos Basin, Brazil',
    lon: -43.00, lat: -25.40, zoom: 5,
    text: 'Petrobras drills through 2 000 m of salt in 2 000 m of water and finds the Tupi field, later renamed Lula, with 5–8 billion barrels. Pre-salt fields make Brazil one of the world\'s fastest-growing producers.',
    url: `${W}Lula_oil_field`, fieldId: 'sa-field-tupi',
  },
  {
    id: 'shale-2008', year: 2008, kind: 'technology', title: '$147 oil and the shale revolution', place: 'Bakken, North Dakota, USA',
    lon: -102.10, lat: 47.95, zoom: 5,
    text: 'Oil peaks at $147 a barrel in July 2008. Horizontal drilling and hydraulic fracturing, proven in the Barnett gas shale and the Bakken, unlock tight oil: US production rises from 5 million barrels a day in 2008 to 13 million by 2019.',
    url: `${W}Shale_oil_extraction`,
  },
  {
    id: 'macondo-2010', year: 2010, kind: 'disaster', title: 'Deepwater Horizon', place: 'Macondo prospect, Gulf of Mexico, USA',
    lon: -88.37, lat: 28.74, zoom: 6,
    text: 'BP\'s Macondo well blows out on 20 April 2010, destroying the Deepwater Horizon rig and killing 11. About 4.9 million barrels spill before the well is capped in July – the largest marine oil spill in history.',
    url: `${W}Deepwater_Horizon_oil_spill`,
  },
  {
    id: 'sverdrup-2010', year: 2010, kind: 'discovery', title: 'Johan Sverdrup: a giant in mature waters', place: 'Utsira High, Norwegian North Sea',
    lon: 2.55, lat: 58.85, zoom: 6,
    text: 'Lundin\'s Avaldsnes discovery in 2010 and Statoil\'s Aldous Major South in 2011 prove to be one field holding some 2.7 billion barrels – in an area explored for 40 years. On stream in 2019, powered from shore, it produces a third of Norway\'s oil.',
    url: `${W}Johan_Sverdrup_oil_field`, fieldId: 'no-field-26376286',
  },
  {
    id: 'opec-2014', year: 2014, kind: 'market', title: 'OPEC lets the price fall', place: 'Vienna, Austria',
    lon: 16.37, lat: 48.21, zoom: 4,
    text: 'On 27 November 2014 OPEC declines to cut output in the face of US shale growth. Brent falls from $115 in June to under $50 by January 2015; the OPEC+ alliance with Russia follows in 2016.',
    url: `${W}2010s_oil_glut`,
  },
  {
    id: 'us-largest-2018', year: 2018, kind: 'market', title: 'The United States is again the largest producer', place: 'Permian Basin, Texas, USA',
    lon: -102.08, lat: 31.99, zoom: 5,
    text: 'Driven by the Permian Basin, US crude output overtakes Russia and Saudi Arabia in 2018 – the first time the US leads since the 1970s. The country becomes a net exporter of petroleum in 2020.',
    url: `${W}Permian_Basin_(North_America)`,
  },
  {
    id: 'covid-2020', year: 2020, kind: 'market', title: 'Negative oil prices', place: 'Cushing, Oklahoma, USA',
    lon: -96.77, lat: 35.98, zoom: 4,
    text: 'COVID-19 lockdowns cut world oil demand by a fifth in April 2020. With storage at Cushing nearly full, the expiring WTI futures contract settles at −$37.63 on 20 April; OPEC+ agrees a record cut of 9.7 million barrels a day.',
    url: `${W}2020_Russia%E2%80%93Saudi_Arabia_oil_price_war`,
  },
  {
    id: 'ukraine-2022', year: 2022, kind: 'geopolitics', title: 'Russia\'s invasion of Ukraine redraws the gas map', place: 'Nord Stream, Baltic Sea',
    lon: 15.40, lat: 55.50, zoom: 4,
    text: 'After the 24 February 2022 invasion, Europe cuts Russian pipeline gas from 40 % of supply to under 10 %, replaces it with LNG, and bans seaborne Russian crude. The Nord Stream pipelines are sabotaged on 26 September 2022.',
    url: `${W}2022_Nord_Stream_pipeline_sabotage`,
  },
];

export const HISTORY_EVENTS_BY_ID = new Map(HISTORY_EVENTS.map((e) => [e.id, e]));
