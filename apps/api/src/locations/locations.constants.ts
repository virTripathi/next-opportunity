import type { RegisterCoverage } from '@runglane/shared-types';

/**
 * Countries with verified free official registers or bulk historical datasets in V1.
 */
export const COUNTRY_SPONSOR_COVERAGE: Record<string, RegisterCoverage> = {
  GB: 'active_register',
  NL: 'active_register',
  DK: 'active_register',
  NZ: 'active_register',
  US: 'historical_dataset',
  CA: 'historical_dataset',
  IE: 'historical_dataset',
  AU: 'historical_dataset',
};

export const PUBLIC_SPONSOR_REGISTER_COUNTRIES = new Set<string>(
  Object.keys(COUNTRY_SPONSOR_COVERAGE),
);

/**
 * Common abbreviations and colloquial country names mapped to ISO 3166-1 alpha-2 codes.
 */
export const COUNTRY_ALIASES: Record<string, string[]> = {
  GB: ['uk', 'u.k.', 'united kingdom', 'great britain', 'britain', 'england', 'scotland', 'wales'],
  US: ['us', 'u.s.', 'usa', 'u.s.a.', 'united states', 'united states of america', 'america'],
  NL: ['nl', 'netherlands', 'the netherlands', 'holland', 'nederland'],
  IN: ['in', 'india', 'bharat'],
  AU: ['au', 'australia', 'aus'],
  CA: ['ca', 'canada'],
  DE: ['de', 'germany', 'deutschland'],
  IE: ['ie', 'ireland', 'republic of ireland'],
  SG: ['sg', 'singapore'],
  NZ: ['nz', 'new zealand', 'aotearoa'],
  AE: ['ae', 'uae', 'u.a.e.', 'united arab emirates', 'dubai', 'abu dhabi'],
  CH: ['ch', 'switzerland', 'schweiz', 'suisse'],
  FR: ['fr', 'france'],
  SE: ['se', 'sweden', 'sverige'],
  DK: ['dk', 'denmark', 'danmark'],
  NO: ['no', 'norway', 'norge'],
  ES: ['es', 'spain', 'espana'],
  PL: ['pl', 'poland', 'polska'],
  JP: ['jp', 'japan'],
};

/**
 * High-frequency historic/anglicized city aliases supplemented onto GeoNames alternateNames.
 */
export const CITY_ALIASES: Record<string, string[]> = {
  bengaluru: ['bangalore', 'blr'],
  mumbai: ['bombay'],
  kolkata: ['calcutta'],
  chennai: ['madras'],
  gurugram: ['gurgaon'],
  pune: ['poona'],
  kochi: ['cochin'],
  thiruvananthapuram: ['trivandrum'],
  'new delhi': ['delhi', 'ncr', 'delhi ncr'],
  delhi: ['new delhi', 'ncr'],
  hyderabad: ['hyd'],
  "'s-gravenhage": ['the hague', 'den haag'],
  'the hague': ['den haag', "'s-gravenhage"],
  munchen: ['munich'],
  koln: ['cologne'],
  wien: ['vienna'],
  praha: ['prague'],
  zurich: ['zuerich'],
  geneve: ['geneva'],
  roma: ['rome'],
  milano: ['milan'],
  warszawa: ['warsaw'],
  moskva: ['moscow'],
};

/**
 * Common US state abbreviations for parsing job locations like "Austin, TX" or "San Francisco, CA".
 */
export const US_STATE_ABBREVIATIONS: Record<string, string> = {
  AL: 'Alabama',
  AK: 'Alaska',
  AZ: 'Arizona',
  AR: 'Arkansas',
  CA: 'California',
  CO: 'Colorado',
  CT: 'Connecticut',
  DE: 'Delaware',
  DC: 'District of Columbia',
  FL: 'Florida',
  GA: 'Georgia',
  HI: 'Hawaii',
  ID: 'Idaho',
  IL: 'Illinois',
  IN: 'Indiana',
  IA: 'Iowa',
  KS: 'Kansas',
  KY: 'Kentucky',
  LA: 'Louisiana',
  ME: 'Maine',
  MD: 'Maryland',
  MA: 'Massachusetts',
  MI: 'Michigan',
  MN: 'Minnesota',
  MS: 'Mississippi',
  MO: 'Missouri',
  MT: 'Montana',
  NE: 'Nebraska',
  NV: 'Nevada',
  NH: 'New Hampshire',
  NJ: 'New Jersey',
  NM: 'New Mexico',
  NY: 'New York',
  NC: 'North Carolina',
  ND: 'North Dakota',
  OH: 'Ohio',
  OK: 'Oklahoma',
  OR: 'Oregon',
  PA: 'Pennsylvania',
  RI: 'Rhode Island',
  SC: 'South Carolina',
  SD: 'South Dakota',
  TN: 'Tennessee',
  TX: 'Texas',
  UT: 'Utah',
  VT: 'Vermont',
  VA: 'Virginia',
  WA: 'Washington',
  WV: 'West Virginia',
  WI: 'Wisconsin',
  WY: 'Wyoming',
};
