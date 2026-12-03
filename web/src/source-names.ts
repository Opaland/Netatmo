// Names of the collector's sources (meta.sources keys) in the app's words: État des données, the
// incidents, and the tokens to renew (#750). Kept apart from pages.ts so that the Accueil can read
// it without importing the page registry.
export const SOURCE_NAME: Record<string, string> = {
  intuis: 'Intuis',
  'open-meteo': 'météo',
  netatmo: 'station Netatmo',
  linky: 'Linky',
  'linky-30min': 'Linky à la demi-heure',
  shelly: 'prises Shelly',
  meross: 'prises Meross',
  'releve-horaire': 'relevé horaire',
  appareils: 'état des appareils',
  ia: 'analyse IA',
};
