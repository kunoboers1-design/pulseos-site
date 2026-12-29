// MARK: - Onderwerpen en serverconfiguratie
// Comment NL: Website en conceptcampagnes gebruiken dezelfde koppeling, zonder terugval naar een andere doelgroep.
export const apps = Object.freeze({
  pulsefx: 'PulseFX', pulsevinyl: 'PulseVinyl', pulserecipes: 'PulseRecipes', pulsesidequest: 'PulseSideQuest',
  pulsereflect: 'PulseReflect', pulsewiish: 'PulseWiish', pulselift: 'PulseLift', pulsehabits: 'PulseHabits'
});
export const isId = value => ['number', 'string'].includes(typeof value)
  && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));

export function listIdsFor(env, topics) {
  // Comment NL: Lijstnummers zijn per account uniek. De oude algemene lijst staat in een ander account.
  if (!env.BREVO_TOPICS_API_KEY?.trim() || env.BREVO_TOPICS_API_KEY === env.BREVO_API_KEY) {
    throw new Error('Missing separate topics account');
  }
  const mapping = JSON.parse(env.BREVO_TOPIC_LIST_IDS || '{}');
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) throw new Error('Invalid list mapping');
  const ids = Object.values(mapping);
  if (!ids.every(isId) || new Set(ids.map(Number)).size !== ids.length) throw new Error('Invalid or overlapping lists');
  return [...new Set(topics)].map(topic => {
    if (!Object.hasOwn(apps, topic) && !['releases', 'blog'].includes(topic)) throw new Error('Unknown topic');
    const value = mapping[topic];
    if (!isId(value)) throw new Error('Missing list');
    return Number(value);
  });
}
