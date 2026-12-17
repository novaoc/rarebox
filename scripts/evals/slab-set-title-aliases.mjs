import assert from 'node:assert/strict'
import { matchGradedGuide } from '../../src/utils/gradedGuide.js'

const mtg = {
  type:'graded',game:'mtg',name:'The One Ring',setName:'The Lord of the Rings: Tales of Middle-earth',
  number:'246',priceVariant:'foil',_lang:'en',gradingCompany:'PSA',grade:'10',
}
const pc='https://www.pricecharting.com/game/'
const ring='magic-lord-of-the-rings/the-one-ring-foil-246'
assert.equal(matchGradedGuide(mtg,pc+ring),true)
for(const wrong of [
  'magic-lord-of-the-rings/the-one-ring-246',
  'magic-lord-of-the-rings/the-one-ring-foil-247',
  'magic-lord-of-the-rings/the-one-ring-etched-foil-246',
  'magic-lord-of-the-rings-commander/the-one-ring-foil-246',
  'magic-japanese-lord-of-the-rings/the-one-ring-foil-246',
  'lorcana-lord-of-the-rings/the-one-ring-foil-246',
]) assert.equal(matchGradedGuide(mtg,pc+wrong),false,wrong)
assert.equal(matchGradedGuide({...mtg,setName:'The Lord of the Rings: Tales of Middle-earth Commander'},pc+ring),false)

const lor = {
  type:'graded',game:'lorcana',name:'Elsa — Spirit of Winter',setName:'The First Chapter',
  number:'207',_lang:'en',gradingCompany:'PSA',grade:'10',
}
const elsa='lorcana-first-chapter/elsa-spirit-of-winter-207'
assert.equal(matchGradedGuide(lor,pc+elsa),true)
for(const wrong of [
  'lorcana-first-chapter/elsa-spirit-of-winter-42',
  'lorcana-first-chapter/elsa-spirit-of-winter-207-promo',
  'lorcana-first-chapter-promos/elsa-spirit-of-winter-207',
  'lorcana-japanese-first-chapter/elsa-spirit-of-winter-207',
  'lorcana-fabled/elsa-spirit-of-winter-207',
]) assert.equal(matchGradedGuide(lor,pc+wrong),false,wrong)
assert.equal(matchGradedGuide({...lor,_lang:'ja'},pc+elsa),false)
console.log('PASS exact Lorcana The First Chapter #207 and Magic LTR #246 foil aliases; distinct grade guide printing, reprint, language, and finish guards')
