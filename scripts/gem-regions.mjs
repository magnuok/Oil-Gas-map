/**
 * GEM-backed regions: GEM country name → ISO 3166-1 alpha-2, grouped into the app's regions.
 * Ids must match src/config/regions.ts; every GEM country belongs to exactly one region.
 * Shared by scripts/fetch-gem.mjs (builds the snapshots) and scripts/sources.mjs (source registry).
 */
export const GEM_REGIONS = {
  me: {
    name: 'Middle East',
    countries: {
      'Saudi Arabia': 'SA', 'United Arab Emirates': 'AE', Qatar: 'QA', Kuwait: 'KW', Iraq: 'IQ', Iran: 'IR', Oman: 'OM', Bahrain: 'BH',
      Yemen: 'YE', Syria: 'SY', Israel: 'IL', Jordan: 'JO', Lebanon: 'LB', Palestine: 'PS',
    },
  },
  eu: {
    name: 'Europe (excl. Norway & UK)',
    simplify: true,
    countries: {
      Netherlands: 'NL', Denmark: 'DK', Germany: 'DE', Poland: 'PL', Italy: 'IT', Romania: 'RO', Ireland: 'IE', France: 'FR', Spain: 'ES',
      Portugal: 'PT', Belgium: 'BE', Austria: 'AT', Hungary: 'HU', Croatia: 'HR', Bulgaria: 'BG', Greece: 'GR', Albania: 'AL', Serbia: 'RS',
      'Bosnia and Herzegovina': 'BA', 'North Macedonia': 'MK', Montenegro: 'ME', Kosovo: 'XK', Slovenia: 'SI', Slovakia: 'SK', Czechia: 'CZ',
      'Czech Republic': 'CZ', Lithuania: 'LT', Latvia: 'LV', Estonia: 'EE', Finland: 'FI', Sweden: 'SE', Switzerland: 'CH', Iceland: 'IS',
      'Faroe Islands': 'FO', Ukraine: 'UA', Moldova: 'MD', Belarus: 'BY', Türkiye: 'TR', Turkey: 'TR', Cyprus: 'CY', Malta: 'MT', Luxembourg: 'LU',
    },
  },
  cis: {
    name: 'Russia & Caspian',
    simplify: true,
    countries: {
      Russia: 'RU', Kazakhstan: 'KZ', Azerbaijan: 'AZ', Turkmenistan: 'TM', Uzbekistan: 'UZ', Georgia: 'GE', Armenia: 'AM', Kyrgyzstan: 'KG',
      Tajikistan: 'TJ', Mongolia: 'MN',
    },
  },
  af: {
    name: 'Africa',
    simplify: true,
    countries: {
      Nigeria: 'NG', Egypt: 'EG', Algeria: 'DZ', Angola: 'AO', Libya: 'LY', Tanzania: 'TZ', 'Republic of the Congo': 'CG',
      'Democratic Republic of the Congo': 'CD', Mozambique: 'MZ', "Côte d'Ivoire": 'CI', 'South Sudan': 'SS', Sudan: 'SD', Chad: 'TD',
      Namibia: 'NA', 'South Africa': 'ZA', Mauritania: 'MR', Ethiopia: 'ET', Uganda: 'UG', Senegal: 'SN', Tunisia: 'TN', Cameroon: 'CM',
      Ghana: 'GH', Kenya: 'KE', Gabon: 'GA', 'Equatorial Guinea': 'GQ', Zimbabwe: 'ZW', Morocco: 'MA', Madagascar: 'MG', Niger: 'NE',
      Benin: 'BJ', Togo: 'TG', Liberia: 'LR', 'Sierra Leone': 'SL', Guinea: 'GN', 'Guinea-Bissau': 'GW', 'The Gambia': 'GM', Gambia: 'GM',
      Mali: 'ML', 'Burkina Faso': 'BF', Eritrea: 'ER', Djibouti: 'DJ', Somalia: 'SO', Rwanda: 'RW', Burundi: 'BI', Zambia: 'ZM', Malawi: 'MW',
      Botswana: 'BW', Eswatini: 'SZ', Lesotho: 'LS', 'Western Sahara': 'EH', 'Central African Republic': 'CF', 'São Tomé and Príncipe': 'ST',
      'Sao Tome and Principe': 'ST', Seychelles: 'SC', Mauritius: 'MU', Comoros: 'KM', 'Cape Verde': 'CV', 'Cabo Verde': 'CV',
    },
  },
  ca: { name: 'Canada', simplify: true, countries: { Canada: 'CA' } },
  us: { name: 'United States', simplify: true, countries: { 'United States': 'US', 'United States of America': 'US' } },
  mx: { name: 'Mexico', simplify: true, countries: { Mexico: 'MX' } },
  sa: {
    name: 'South & Central America',
    simplify: true,
    countries: {
      Argentina: 'AR', Brazil: 'BR', Colombia: 'CO', Peru: 'PE', Venezuela: 'VE', Guyana: 'GY', Ecuador: 'EC', 'Trinidad and Tobago': 'TT',
      Bolivia: 'BO', Suriname: 'SR', Cuba: 'CU', Chile: 'CL', Barbados: 'BB', Jamaica: 'JM', Guatemala: 'GT', 'Falkland Islands': 'FK',
      Uruguay: 'UY', Paraguay: 'PY', Belize: 'BZ', Honduras: 'HN', 'El Salvador': 'SV', Nicaragua: 'NI', 'Costa Rica': 'CR', Panama: 'PA',
      'Dominican Republic': 'DO', Haiti: 'HT', Bahamas: 'BS', 'Puerto Rico': 'PR', Aruba: 'AW', Curaçao: 'CW', Grenada: 'GD',
      'French Guiana': 'GF', 'Saint Lucia': 'LC', 'Saint Vincent and the Grenadines': 'VC', 'Antigua and Barbuda': 'AG', Dominica: 'DM',
      'Saint Kitts and Nevis': 'KN', Bermuda: 'BM', 'Cayman Islands': 'KY', Martinique: 'MQ', Guadeloupe: 'GP', Greenland: 'GL',
    },
  },
  asia: {
    name: 'Asia',
    simplify: true,
    countries: {
      China: 'CN', Indonesia: 'ID', Malaysia: 'MY', India: 'IN', Thailand: 'TH', Pakistan: 'PK', Vietnam: 'VN', Brunei: 'BN', Bangladesh: 'BD',
      Myanmar: 'MM', 'Timor-Leste': 'TL', Philippines: 'PH', Japan: 'JP', 'South Korea': 'KR', 'North Korea': 'KP', Taiwan: 'TW',
      Afghanistan: 'AF', 'Sri Lanka': 'LK', Nepal: 'NP', Cambodia: 'KH', Laos: 'LA', Singapore: 'SG', 'Hong Kong': 'HK', Bhutan: 'BT',
      Maldives: 'MV',
    },
  },
  au: {
    name: 'Australia & Oceania',
    simplify: true,
    countries: {
      Australia: 'AU', 'New Zealand': 'NZ', 'Papua New Guinea': 'PG', Fiji: 'FJ', 'Solomon Islands': 'SB', Vanuatu: 'VU', 'New Caledonia': 'NC',
      'French Southern Territories': 'TF', Tonga: 'TO', Samoa: 'WS', Palau: 'PW', Micronesia: 'FM', 'Marshall Islands': 'MH', Kiribati: 'KI',
      Nauru: 'NR', Tuvalu: 'TV', Guam: 'GU',
    },
  },
};
