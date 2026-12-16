// Forgiving text matching for the search: accents and case are ignored, word
// order does not matter, and a near-miss in a short field (a title) still
// counts when nothing matches exactly.

const foldCache = new Map()

/** Lower-case and strip accents, keeping the string length (so match offsets still line up). */
export function fold(text) {
    const key = String(text ?? '')
    let out = foldCache.get(key)
    if (out === undefined) {
        out = key.replace(/[À-ɏ]/g, c => c.normalize('NFD')[0]).toLowerCase()
        foldCache.set(key, out)
    }
    return out
}

/** True when `a` and `b` differ by at most one inserted, deleted or changed letter. */
export function withinOneEdit(a, b) {
    const d = a.length - b.length
    if (d > 1 || d < -1) return false
    let i = 0
    while (i < a.length && i < b.length && a[i] === b[i]) i++
    if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1)
    return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1)
}

export function searchWords(term) {
    return fold(term).trim().split(/\s+/).filter(Boolean)
}

const FUZZY_MAX_LENGTH = 160 // titles and names only, never body text
const FUZZY_MIN_WORD = 4 // "net" vs "not" is not a typo

/** Returns (text) => boolean. `fuzzy` allows one typo per word, in short fields only. */
export function makeMatcher(term, fuzzy = false) {
    const words = searchWords(term)
    if (words.length === 0) return () => false
    if (!fuzzy) {
        return (text) => {
            if (!text) return false
            const t = fold(text)
            return words.every(w => t.includes(w))
        }
    }
    return (text) => {
        if (!text || String(text).length > FUZZY_MAX_LENGTH) return false
        const t = fold(text)
        const tokens = t.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
        return words.every(w => t.includes(w) || (w.length >= FUZZY_MIN_WORD && tokens.some(x => withinOneEdit(w, x))))
    }
}
