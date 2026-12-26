/**
 * Community card slang — the names collectors actually say out loud.
 *
 * "moonbreon" is not on any card, but everyone at a show knows it's the
 * Umbreon VMAX alt art from Evolving Skies. A nickname fires ONLY when it
 * equals the WHOLE query (after trimming) — "bolt" alone is Lightning
 * Bolt, but "thunderbolt pikachu" is left alone — and rewrites into a
 * canonical query that the normal search brain (set codes, collector
 * numbers, targeted lookups) resolves precisely.
 *
 * Curated, not crowdsourced: only slang with one unambiguous meaning.
 * label is what the understood-badge shows.
 */

const N = (q, label) => ({ q, label })
const M = (q, label) => ({ q, label, game: 'mtg' })
const Y = (q, label) => ({ q, label, game: 'yugioh' })

export const NICKNAMES = {
  // ── Pokémon ──
  'moonbreon': { ...N('umbreon vmax swsh7 215', 'Umbreon VMAX (Evolving Skies #215)'), game: 'pokemon', printingId: 'swsh7-215' },
  'bubble mew': { ...N('mew ex sv4pt5 232', 'Mew ex (Paldean Fates #232)'), game: 'pokemon', printingId: 'sv4pt5-232' },
  'zard': N('charizard', 'Charizard'),
  'base zard': N('charizard base1 4', 'Charizard (Base Set #4)'),
  'base set zard': N('charizard base1 4', 'Charizard (Base Set #4)'),
  'reshizard': N('reshiram charizard gx', 'Reshiram & Charizard-GX'),
  'pikarom': N('pikachu zekrom gx', 'Pikachu & Zekrom-GX'),
  'adp': N('arceus dialga palkia gx', 'Arceus & Dialga & Palkia-GX'),
  'van gogh pikachu': N('pikachu with grey felt hat', 'Pikachu with Grey Felt Hat (Van Gogh promo)'),
  'birthday pikachu': N('pikachu basep 24', "Birthday Pikachu (Black Star promo #24)"),
  'rayray': N('rayquaza', 'Rayquaza'),

  // ── Magic ──
  'bolt': M('lightning bolt', 'Lightning Bolt'),
  'goyf': M('tarmogoyf', 'Tarmogoyf'),
  'tarmo': M('tarmogoyf', 'Tarmogoyf'),
  'jtms': M('jace the mind sculptor', 'Jace, the Mind Sculptor'),
  'bob': M('dark confidant', 'Dark Confidant'),
  'snappy': M('snapcaster mage', 'Snapcaster Mage'),
  'fow': M('force of will', 'Force of Will'),
  'stp': M('swords to plowshares', 'Swords to Plowshares'),
  'lotus': M('black lotus', 'Black Lotus'),
  'bowmasters': M('orcish bowmasters', 'Orcish Bowmasters'),
  'k command': M('kolaghan command', "Kolaghan's Command"),
  'cryptic': M('cryptic command', 'Cryptic Command'),
  'wog': M('wrath of god', 'Wrath of God'),
  'mom': M('mother of runes', 'Mother of Runes'),
  'sad robot': M('solemn simulacrum', 'Solemn Simulacrum'),

  // ── Yu-Gi-Oh! ──
  'ash': Y('ash blossom', 'Ash Blossom & Joyous Spring'),
  'imperm': Y('infinite impermanence', 'Infinite Impermanence'),
  'droll': Y('droll lock bird', 'Droll & Lock Bird'),
  'nib': Y('nibiru', 'Nibiru, the Primal Being'),
  'dm': Y('dark magician', 'Dark Magician'),
  'dmg': Y('dark magician girl', 'Dark Magician Girl'),
  'bewd': Y('blue-eyes white dragon', 'Blue-Eyes White Dragon'),
  'rebd': Y('red-eyes black dragon', 'Red-Eyes Black Dragon'),
  'pot': Y('pot of greed', 'Pot of Greed'),
  'called by': Y('called by the grave', 'Called by the Grave'),

  // ── One Piece ──
  'nika': N('monkey d luffy op05 119', 'Monkey.D.Luffy "Nika" (OP05-119)'),
  'gear 5': N('monkey d luffy op05 119', 'Monkey.D.Luffy "Nika" (OP05-119)'),
  'gear five': N('monkey d luffy op05 119', 'Monkey.D.Luffy "Nika" (OP05-119)'),
  'whitebeard': N('edward newgate', 'Edward.Newgate (Whitebeard)'),
  'big mom': N('charlotte linlin', 'Charlotte Linlin (Big Mom)'),
}

/** Whole-query nickname lookup. Returns { q, label } or null. */
export function resolveNickname(raw) {
  const key = String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ')
  // The nickname denotes one English printing. An explicit English
  // qualifier is compatible; JP or arbitrary extra words must not match it.
  const alias = key.replace(/^(?:en|eng|english) | (?:en|eng|english)$/g, '')
  // The set label is redundant only for this exact nickname and printing.
  // A conflicting set, language or extra name still must not resolve it.
  // ES is a collector shorthand here, not a global language alias. The
  // exact nickname may carry its own (and only its own) set and number.
  const moon = alias.replace(/(?:^| )#?0*215(?:\/203)?(?= |$)/g, ' ').trim().replace(/\s+/g, ' ')
  if (/^(?:(?:evolving skies|swsh7|evs|es) moon\s*breon|moon\s*breon(?: (?:evolving skies|swsh7|evs|es))?)$/.test(moon)) {
    return NICKNAMES.moonbreon
  }
  if (/^(?:(?:paldean fates|paf|sv4pt5) bubble\s*mew|bubble\s*mew(?: (?:paldean fates|paf|sv4pt5))?)$/.test(alias)) {
    return NICKNAMES['bubble mew']
  }
  return Object.hasOwn(NICKNAMES, key) ? NICKNAMES[key] : null
}
