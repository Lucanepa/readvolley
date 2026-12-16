// Run: node scripts/check-search-text.mjs
import assert from 'node:assert/strict'
import { fold, withinOneEdit, makeMatcher } from '../src/services/searchText.js'
assert.equal(fold('Übergabe É').length, 'Übergabe É'.length)
assert.equal(fold('Café'), 'cafe')
assert(withinOneEdit('serve', 'serv') && withinOneEdit('serve', 'surve') && !withinOneEdit('serve', 'sxrvx'))
assert(makeMatcher('ball play')('Ball in play'))
assert(!makeMatcher('rulling', false)('Correct ruling'))
assert(makeMatcher('rulling', true)('Ruling'))
assert(!makeMatcher('net', true)('not'))
console.log('ok')
