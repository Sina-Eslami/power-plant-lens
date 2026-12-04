/**
 * Common alternative names, abbreviations and former names, keyed by ISO3.
 * Matching on official names alone fails for how people actually type
 * ("USA", "UK", "Holland", "Ivory Coast"). Names in the data are searched
 * automatically; only add what differs from them here.
 */
export const ALIASES = {
  USA: ['USA', 'US', 'United States', 'America', 'U.S.'],
  GBR: ['UK', 'Great Britain', 'Britain', 'England', 'Scotland', 'Wales', 'Northern Ireland'],
  NLD: ['Holland', 'The Netherlands', 'Nederland'],
  DEU: ['Deutschland'],
  CHE: ['Swiss', 'Schweiz', 'Suisse'],
  ESP: ['España'],
  KOR: ['Korea', 'Republic of Korea', 'ROK'],
  PRK: ['DPRK', "Democratic People's Republic of Korea"],
  RUS: ['Russian Federation'],
  CZE: ['Czechia'],
  CIV: ['Ivory Coast', 'Cote dIvoire'],
  COD: ['DRC', 'DR Congo', 'Congo-Kinshasa'],
  COG: ['Republic of the Congo', 'Congo-Brazzaville'],
  MMR: ['Burma'],
  ARE: ['UAE', 'Emirates'],
  SWZ: ['Swaziland'],
  MKD: ['Macedonia'],
  CPV: ['Cape Verde', 'Cabo Verde'],
  TUR: ['Türkiye', 'Turkiye'],
  IRN: ['Persia'],
  LAO: ["Lao People's Democratic Republic"],
  SYR: ['Syria'],
  BRN: ['Brunei'],
  VNM: ['Viet Nam'],
  TWN: ['Republic of China', 'Chinese Taipei'],
  CHN: ['PRC', "People's Republic of China"],
  BIH: ['Bosnia'],
  TZA: ['United Republic of Tanzania'],
  PSE: ['Palestinian Territories', 'West Bank', 'Gaza'],
  NZL: ['Aotearoa'],
  TLS: ['East Timor'],
};
