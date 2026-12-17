import assert from 'node:assert/strict'
import { parseSlabSearchQuery, pokemonSearchSelection, validateSlabGrade } from '../../src/utils/slabSearch.js'
import { matchGradedGuide, findSlabGuideQuery } from '../../src/utils/gradedGuide.js'
import { priceForGrade } from '../../src/services/priceServer.js'

assert.deepEqual(parseSlabSearchQuery('Moonbreon PSA 10'), {
  query: 'Moonbreon', selectedGrade: { gradingCompany: 'PSA', grade: '10' }, error: '',
})
assert.deepEqual(parseSlabSearchQuery('Pikachu #025 (CGC 9.5) JP'), {
  query: 'Pikachu #025 JP', selectedGrade: { gradingCompany: 'CGC', grade: '9.5' }, error: '',
})
assert.deepEqual(parseSlabSearchQuery('BGS Black Label 10 Ahri OGN'), {
  query: 'Ahri OGN', selectedGrade: { gradingCompany: 'BGS Black', grade: '10' }, error: '',
})
assert.equal(parseSlabSearchQuery('Umbreon VMAX').query, 'Umbreon VMAX')
assert.equal(parseSlabSearchQuery('Umbreon PSA 9.5').selectedGrade, null)
assert.match(parseSlabSearchQuery('Umbreon PSA 10 BGS 9').error, /one grader/)
assert.match(parseSlabSearchQuery('PSA10').error, /card name/)
assert.equal(validateSlabGrade({ gradingCompany: 'PSA', grade: '9.5' }), null)

const choice = pokemonSearchSelection({
  id: 'SV2a-025', name: 'Pikachu', number: '025', set: 'Pokémon Card 151 (SV2a)',
  image: 'local-art', priceVariant: 'masterball', _raw: { id: 'different-printing', name: 'Bad' },
}, { setId: 'SV2a', setName: 'Pokémon Card 151 (SV2a)', number: '025', lang: 'ja', tcgplayerId: '1234' })
assert.deepEqual([choice.id, choice.name, choice.number, choice.set.id, choice.set.name, choice._lang, choice.tcgplayerId,
  choice.priceVariant, choice.images.small], ['SV2a-025','Pikachu','025','SV2a','Pokémon Card 151','ja','1234','masterball','local-art'])

const moon = { type: 'graded', game: 'pokemon', name: 'Umbreon VMAX', setName: 'Evolving Skies', number: '215',
  _lang: null, gradingCompany: 'PSA', grade: '10', priceVariant: 'holofoil' }
const moonGuide = 'https://www.pricecharting.com/game/pokemon-evolving-skies/umbreon-vmax-215'
assert.equal(matchGradedGuide(moon, moonGuide), true)
assert.equal(matchGradedGuide({ ...moon, _lang: 'fr' }, moonGuide), false)
assert.equal(matchGradedGuide({ ...moon, _lang: null, cardData: { _lang: 'ja' } }, moonGuide), false)

const jp = { type: 'graded', game: 'pokemon', name: 'Pikachu', setName: 'Pokémon Card 151', number: '025', _lang: 'ja',
  gradingCompany: 'CGC', grade: '9.5', priceVariant: 'masterball' }
const path = 'https://www.pricecharting.com/game/pokemon-japanese-scarlet-%26-violet-151/'
assert.match(findSlabGuideQuery(jp), /Japanese Master Ball #025$/)
assert.equal(matchGradedGuide(jp, path + 'pikachu-master-ball-25'), true)
assert.equal(matchGradedGuide({ ...jp, name: 'Pikachu (JP)' }, path + 'pikachu-master-ball-25'), true)
assert.equal(matchGradedGuide(jp, path + 'pikachu-25'), false)
assert.equal(matchGradedGuide(jp, path + 'pikachu-poke-ball-25'), false)
assert.equal(matchGradedGuide(jp, path + 'pikachu-master-ball-26'), false)
assert.equal(matchGradedGuide({ ...jp, cardData: { _lang: 'en' } }, path + 'pikachu-master-ball-25'), false)
assert.equal(matchGradedGuide(jp, 'https://www.pricecharting.com/game/pokemon-scarlet-%26-violet-151/pikachu-master-ball-25'), false)
const bolt = { type: 'graded', game: 'mtg', name: 'Lightning Bolt', setName: 'Magic 2011', number: '149', _lang: 'en',
  gradingCompany: 'PSA', grade: '10', priceVariant: 'foil' }
assert.equal(matchGradedGuide(bolt,'https://www.pricecharting.com/game/magic-2011/lightning-bolt-foil-149'), true)
assert.equal(matchGradedGuide(bolt,'https://www.pricecharting.com/game/magic-2011/lightning-bolt-149'), false)
assert.equal(priceForGrade({ price1: 99 }, 'psa10', { grade9: 60 }), null)
assert.equal(priceForGrade({ price1: 99 }, 'grade9_5', { grade9_5: 0 }), 0)
console.log('PASS grade query, exact search selection, Japanese Master Ball, Magic foil, grade isolation and real zero.')
