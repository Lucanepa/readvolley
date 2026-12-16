import React, { useState, useEffect, useMemo, useRef, useDeferredValue, memo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Search, X, Book, AlertCircle, Info, ShieldCheck, Image as ImageIcon, List, ChevronDown, SlidersHorizontal, Loader2, RotateCw } from 'lucide-react'
import { api } from './services/api'
import { accordionMotion, tabPanelMotion } from './styles/motion'
import { fold, makeMatcher, searchWords } from './services/searchText'
import {
    SearchInput, IconButton, Button, SegmentedControl, FilterPill, RowList, Row, SectionHeader,
    Chip, EmptyState, SkeletonRows, FormError, FOCUS_RING, cn,
} from './ui/volleyui'

// A broad term matches a few hundred entries. Rendering them all on every
// keystroke cost ~90ms a frame, and nobody scrolls past the first screenful —
// so the list grows as it is scrolled instead.
const PAGE_SIZE = 40

const CATEGORIES = [
    { id: 'all', label: 'All', icon: Search },
    { id: 'rulebook', label: 'Rulebook', icon: Book },
    { id: 'casebook', label: 'Casebook', icon: AlertCircle },
    { id: 'guidelines', label: 'Guidelines', icon: Info },
    { id: 'protocol', label: 'Protocol', icon: ShieldCheck },
    { id: 'diagrams', label: 'Diagrams', icon: ImageIcon },
    { id: 'gestures', label: 'Signals', icon: List }
]

const DISCIPLINES = [
    { value: 'all', label: 'Both' },
    { value: 'indoor', label: 'Indoor' },
    { value: 'beach', label: 'Beach' },
]

const ENV_LABEL = { indoor: 'Indoor', beach: 'Beach' }

// The last few searches that found something, kept on this device only.
const RECENT_KEY = 'readvolley-recent-searches'
const RECENT_MAX = 5
const loadRecent = () => {
    try {
        const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
        return Array.isArray(list) ? list.filter(x => typeof x === 'string').slice(0, RECENT_MAX) : []
    } catch { return [] }
}

function SearchView({ onClose, initialEnvironment }) {
    const [allData, setAllData] = useState(null)
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState(false)
    const [searchTerm, setSearchTerm] = useState('')
    // Filtering the ~1.2 MB index and rendering the matches costs more than a
    // frame, and doing it on every keystroke made typing stutter (worst frame
    // 156ms). Deferring lets React keep the input responsive and drop
    // intermediate renders it no longer needs.
    const deferredTerm = useDeferredValue(searchTerm)

    // Filters
    const [envFilter, setEnvFilter] = useState(initialEnvironment || 'all') // 'all' | 'indoor' | 'beach'
    const [category, setCategory] = useState('all')
    const [filtersOpen, setFiltersOpen] = useState(false)

    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
    const [recent, setRecent] = useState(loadRecent)

    const filtersRef = useRef(null)
    const filtersToggleRef = useRef(null)

    const activeCategory = CATEGORIES.find(c => c.id === category) || CATEGORIES[0]

    useEffect(() => {
        loadData()
    }, [])

    // The overlay covers the page; keep the page underneath from scrolling
    // along when the results list hits its end.
    useEffect(() => {
        const previous = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        return () => { document.body.style.overflow = previous }
    }, [])

    // Collapse the filter panel on any tap/click outside of it so the results
    // list keeps the full screen height on small devices.
    useEffect(() => {
        if (!filtersOpen) return

        const handlePointerDown = (e) => {
            if (filtersRef.current && filtersRef.current.contains(e.target)) return
            if (filtersToggleRef.current && filtersToggleRef.current.contains(e.target)) return
            setFiltersOpen(false)
        }

        document.addEventListener('pointerdown', handlePointerDown)
        return () => document.removeEventListener('pointerdown', handlePointerDown)
    }, [filtersOpen])

    // Escape peels one layer at a time: the open filter panel first, then the
    // typed query, then the search overlay itself.
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key !== 'Escape') return
            e.preventDefault()
            if (filtersOpen) setFiltersOpen(false)
            else if (searchTerm) { remember(); setSearchTerm('') }
            else onClose()
        }
        document.addEventListener('keydown', handleKeyDown)
        return () => document.removeEventListener('keydown', handleKeyDown)
    })

    const loadData = async () => {
        setLoading(true)
        setLoadError(false)
        try {
            const data = await api.getAllSearchData()
            setAllData(data)
        } catch (e) {
            console.error("Failed to load search data:", e)
            setLoadError(true)
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        setVisibleCount(PAGE_SIZE)
    }, [deferredTerm, category, envFilter])

    // Exact pass first; when nothing matches, a second pass forgives one typo
    // per word in titles and names.
    const { results: filteredResults, fuzzy } = useMemo(() => {
        if (!allData || !deferredTerm.trim()) return { results: [], fuzzy: false }
        const exact = runSearch(allData, deferredTerm, envFilter, category, false)
        if (exact.length > 0 || deferredTerm.trim().length < 4) return { results: exact, fuzzy: false }
        const near = runSearch(allData, deferredTerm, envFilter, category, true)
        return { results: near, fuzzy: near.length > 0 }
    }, [allData, deferredTerm, envFilter, category])


    const writeRecent = (list) => {
        setRecent(list)
        try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)) } catch { /* private mode: keep it in memory only */ }
    }
    // Called when the reader leaves a search that worked (clears it or closes the overlay).
    const remember = () => {
        const term = deferredTerm.trim()
        if (term.length < 3 || filteredResults.length === 0) return
        writeRecent([term, ...recent.filter(r => fold(r) !== fold(term))].slice(0, RECENT_MAX))
    }
    const focusInput = () => document.querySelector('input[aria-label="Search everything"]')?.focus()
    const closeSearch = () => { remember(); onClose() }

    // Per-type totals for the section heads (the list itself is paged).
    const typeCounts = useMemo(() => {
        const counts = {}
        filteredResults.forEach(r => { counts[r.type] = (counts[r.type] || 0) + 1 })
        return counts
    }, [filteredResults])

    // Results arrive already ordered by type, so grouping the visible page
    // is one pass over consecutive runs.
    const sections = useMemo(() => {
        const out = []
        filteredResults.slice(0, visibleCount).forEach(r => {
            const last = out[out.length - 1]
            if (last && last.type === r.type) last.items.push(r)
            else out.push({ type: r.type, items: [r] })
        })
        return out
    }, [filteredResults, visibleCount])

    const showEnv = envFilter === 'all'
    const filterSummary = `${envFilter === 'all' ? 'Indoor and beach' : ENV_LABEL[envFilter]} · ${activeCategory.label}`

    return (
        <div className="flex h-full flex-col bg-gradient-to-b from-stone-50 to-stone-100">
            {/* Top bar: search field, close, filters */}
            <div className="shrink-0 border-b border-stone-200 bg-white pt-[max(0.75rem,env(safe-area-inset-top,0px))]">
                <div className="mx-auto max-w-3xl px-4 pb-3">
                    <div className="flex items-center gap-2">
                        <SearchInput
                            autoFocus
                            aria-label="Search everything"
                            placeholder="Search everything…"
                            enterKeyHint="search"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            wrapperClassName="min-w-0 flex-1"
                            // Chrome's own clear glyph is blue; draw a stone one instead.
                            className="[&::-webkit-search-cancel-button]:appearance-none"
                            trailing={searchTerm ? (
                                <button
                                    type="button"
                                    aria-label="Clear search"
                                    title="Clear search"
                                    onClick={(e) => {
                                        remember()
                                        setSearchTerm('')
                                        e.currentTarget.closest('.relative')?.querySelector('input')?.focus()
                                    }}
                                    className={cn('-mr-2 flex h-9 w-9 items-center justify-center rounded-lg hover:bg-stone-100', FOCUS_RING)}
                                >
                                    <X size={16} aria-hidden />
                                </button>
                            ) : null}
                        />
                        <IconButton variant="close" icon={X} label="Close search" onClick={closeSearch} className="shrink-0" />
                    </div>

                    {/* Filters — collapsed by default, so the results keep the screen height */}
                    <button
                        ref={filtersToggleRef}
                        type="button"
                        aria-expanded={filtersOpen}
                        aria-controls="search-filters"
                        onClick={() => setFiltersOpen(open => !open)}
                        className={cn(
                            'mt-2 inline-flex h-11 max-w-full items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors sm:h-9',
                            filtersOpen ? 'border-stone-300 bg-stone-100 text-stone-800' : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-100',
                            FOCUS_RING
                        )}
                    >
                        <SlidersHorizontal size={13} aria-hidden className="shrink-0 text-stone-400" />
                        <span className="truncate">{filterSummary}</span>
                        <ChevronDown size={13} aria-hidden className={cn('shrink-0 text-stone-400 transition-transform', filtersOpen && 'rotate-180')} />
                    </button>

                    <AnimatePresence initial={false}>
                        {filtersOpen && (
                            <motion.div
                                key="filters"
                                id="search-filters"
                                ref={filtersRef}
                                {...accordionMotion}
                                className="overflow-hidden"
                            >
                                <div className="space-y-3 pt-3">
                                    <div>
                                        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-500">Discipline</p>
                                        <SegmentedControl
                                            ariaLabel="Discipline"
                                            options={DISCIPLINES}
                                            value={envFilter}
                                            onChange={setEnvFilter}
                                            className="sm:max-w-xs"
                                        />
                                    </div>
                                    <div>
                                        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-500">Content</p>
                                        <div role="group" aria-label="Content type" className="scroll-strip scroll-fade-x -mx-4 flex gap-1.5 overflow-x-auto px-4">
                                            {CATEGORIES.map(cat => (
                                                <FilterPill
                                                    key={cat.id}
                                                    active={category === cat.id}
                                                    icon={cat.icon}
                                                    onClick={() => { setCategory(cat.id); setFiltersOpen(false) }}
                                                    className="h-11 sm:h-9"
                                                >
                                                    {cat.label}
                                                </FilterPill>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </div>

            {/* Results area */}
            <div
                onScroll={(e) => {
                    const el = e.currentTarget
                    if (el.scrollTop + el.clientHeight < el.scrollHeight - 600) return
                    setVisibleCount(c => (c < filteredResults.length ? c + PAGE_SIZE : c))
                }}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
            >
                <div className="mx-auto max-w-3xl px-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom,0px))]">
                    {loading ? (
                        <div>
                            <p role="status" className="mb-2 flex items-center gap-1.5 text-xs text-stone-500">
                                <Loader2 size={14} className="animate-spin" aria-hidden />
                                Loading the search index…
                            </p>
                            <SkeletonRows rows={6} pill={false} />
                        </div>
                    ) : loadError ? (
                        <div className="space-y-3 py-6">
                            <FormError size="md">The search index could not be loaded – please check your connection and try again.</FormError>
                            <Button variant="secondary" icon={RotateCw} onClick={loadData}>Try again</Button>
                        </div>
                    ) : deferredTerm.trim() === '' ? (
                        <>
                            <EmptyState icon={Search} title="Start typing to search">
                                Rules, cases, guidelines, protocols, diagrams and signals.
                            </EmptyState>
                            {recent.length > 0 && (
                                <div className="mt-2" role="group" aria-label="Recent searches">
                                    <div className="mb-1.5 flex items-center justify-between">
                                        <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">Recent searches</p>
                                        <button type="button" onClick={() => { writeRecent([]); focusInput() }} className={cn('h-11 sm:h-8 rounded px-2 text-xs text-stone-500 hover:text-stone-800', FOCUS_RING)}>Clear</button>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {recent.map(term => (
                                            <button
                                                key={term}
                                                type="button"
                                                onClick={() => { setSearchTerm(term); focusInput() }}
                                                className={cn('h-11 sm:h-9 max-w-full truncate rounded-full border border-stone-200 bg-white px-3.5 text-xs font-medium text-stone-700 hover:bg-stone-100', FOCUS_RING)}
                                            >
                                                {term}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </>
                    ) : filteredResults.length === 0 ? (
                        <EmptyState icon={Search} title={`No matches for “${deferredTerm.trim()}”`}>
                            Try other words or adjust the filters.
                        </EmptyState>
                    ) : (
                        <motion.div
                            key={`${category}|${envFilter}`}
                            {...tabPanelMotion}
                            className="space-y-6"
                        >
                            <p className="text-xs text-stone-500 tabular-nums">
                                {filteredResults.length} {filteredResults.length === 1 ? 'result' : 'results'}
                                {fuzzy && ' (close matches)'}
                            </p>
                            {sections.map(section => {
                                const cat = CATEGORIES.find(c => c.id === section.type)
                                const Icon = cat?.icon
                                return (
                                    <section key={section.type}>
                                        <SectionHeader
                                            icon={Icon ? <Icon size={13} aria-hidden /> : null}
                                            title={cat?.label ?? section.type}
                                            count={typeCounts[section.type]}
                                        />
                                        <RowList>
                                            {section.items.map(res => (
                                                <SearchResultRow key={res.id} result={res} term={deferredTerm} showEnv={showEnv} />
                                            ))}
                                        </RowList>
                                    </section>
                                )
                            })}
                            {visibleCount < filteredResults.length && (
                                <p className="py-2 text-center text-xs text-stone-500 tabular-nums">
                                    Showing {visibleCount} of {filteredResults.length} – keep scrolling for more
                                </p>
                            )}
                        </motion.div>
                    )}
                </div>
            </div>
        </div>
    )
}

function runSearch(allData, term, envFilter, category, fuzzy) {
    const searchLower = fold(term).trim()
    const match = makeMatcher(term, fuzzy)
    const body = makeMatcher(term, false) // typo forgiveness is for titles and names only
    const results = []
    // Opened from the home screen, the search spans both disciplines.
    const inEnv = (value) => envFilter === 'all' || value === envFilter

    // 1. Rules (Rulebook)
    if (category === 'all' || category === 'rulebook') {
        allData.rules.forEach(rule => {
            if (inEnv(rule.rules_type)) {
                const titleMatch = match(rule.title)
                const textMatch = body(rule.text)
                const nMatch = match(rule.rule_n)

                if (titleMatch || textMatch || nMatch) {
                    results.push({
                        type: 'rulebook',
                        id: `rule-${rule.id}`,
                        title: `Rule ${rule.rule_n}: ${rule.title}`,
                        content: rule.text,
                        raw: rule,
                        env: rule.rules_type
                    })
                }
            }
        })
    }

    // 2. Casebook
    if (category === 'all' || category === 'casebook') {
        // Find rules for current environment
        const envRules = new Set(allData.rules.filter(r => inEnv(r.rules_type)).map(r => r.id))
        // Find case IDs linked to these rules
        const envCaseIds = new Set(allData.casebookRules.filter(cr => envRules.has(cr.rule_id)).map(cr => cr.casebook_id))
        const ruleEnv = new Map(allData.rules.map(r => [r.id, r.rules_type]))
        const caseEnv = new Map(allData.casebookRules.map(cr => [cr.casebook_id, ruleEnv.get(cr.rule_id)]))

        allData.cases.forEach(c => {
            if (envCaseIds.has(c.id)) {
                const textMatch = body(c.case_text)
                const rulingMatch = body(c.case_ruling)
                const nMatch = c.case_number?.toString().includes(searchLower)

                if (textMatch || rulingMatch || nMatch) {
                    results.push({
                        type: 'casebook',
                        id: `case-${c.id}`,
                        title: `Case ${c.case_number}`,
                        content: c.case_text,
                        subContent: c.case_ruling,
                        raw: c,
                        env: caseEnv.get(c.id)
                    })
                }
            }
        })
    }

    // 3. Guidelines
    if (category === 'all' || category === 'guidelines') {
        // Check definitions (legacy guidelines)
        allData.definitions.forEach(def => {
            if (inEnv(def.rules_type)) {
                const termMatch = match(def.term)
                const defMatch = body(def.definition)

                if (termMatch || defMatch) {
                    results.push({
                        type: 'guidelines',
                        id: `def-${def.id}`,
                        title: def.term,
                        content: def.definition,
                        raw: def,
                        env: def.rules_type
                    })
                }
            }
        })

        // Check new guidelines table
        allData.guidelines.forEach(gl => {
            if (inEnv(gl.rules_type)) {
                const titleMatch = match(gl.title)
                const textMatch = body(gl.text)
                const notesMatch = body(gl.notes)

                if (titleMatch || textMatch || notesMatch) {
                    results.push({
                        type: 'guidelines',
                        id: `gl-${gl.id}`,
                        title: gl.title || 'Guideline',
                        content: gl.text,
                        subContent: gl.notes,
                        raw: gl,
                        env: gl.rules_type
                    })
                }
            }
        })
    }

    // 4. Protocols
    if (category === 'all' || category === 'protocol') {
        allData.gameProtocols.forEach(p => {
            if (inEnv(p.rules_type)) {
                const titleMatch = match(p.title)
                const textMatch = body(p.protocolText)

                if (titleMatch || textMatch) {
                    results.push({
                        type: 'protocol',
                        id: `gp-${p.id}`,
                        title: p.title,
                        content: p.protocolText,
                        raw: p,
                        env: p.rules_type
                    })
                }
            }
        })
        allData.otherProtocols.forEach(p => {
            const titleMatch = match(p.title)
            const textMatch = body(p.protocolText)

            if (titleMatch || textMatch) {
                results.push({
                    type: 'protocol',
                    id: `op-${p.id}`,
                    title: p.title,
                    content: p.protocolText,
                    raw: p,
                    env: p.rules_type
                })
            }
        })
    }

    // 5. Diagrams
    if (category === 'all' || category === 'diagrams') {
        allData.diagrams.forEach(d => {
            if (inEnv(d.rules_type)) {
                const titleMatch = match(d.diagram_name)
                const nMatch = match(d.diagram_n)

                if (titleMatch || nMatch) {
                    results.push({
                        type: 'diagrams',
                        id: `diag-${d.id}`,
                        title: `Diagram ${d.diagram_n}: ${d.diagram_name}`,
                        content: '',
                        raw: d,
                        env: d.rules_type
                    })
                }
            }
        })
    }

    // 6. Gestures (Hand Signals)
    if (category === 'all' || category === 'gestures') {
        allData.gestures.forEach(g => {
            if (inEnv(g.rules_type)) {
                const titleMatch = match(g.gesture_name)
                const nMatch = match(g.gesture_n)

                if (titleMatch || nMatch) {
                    results.push({
                        type: 'gestures',
                        id: `gest-${g.id}`,
                        title: `Signal ${g.gesture_n}: ${g.gesture_name}`,
                        content: '',
                        raw: g,
                        env: g.rules_type
                    })
                }
            }
        })
    }

    return results
}

function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Wraps every occurrence of a search word in a <mark>, ignoring case and accents. */
function Highlight({ text, term }) {
    if (!text) return null
    if (!term) return text
    const source = String(text)
    const folded = fold(source)
    // Folding keeps the length; if a rare character broke that, skip the marks.
    if (folded.length !== source.length) return source
    const words = searchWords(term)
    if (words.length === 0) return source
    const re = new RegExp(`(${words.map(escapeRegExp).join('|')})`, 'g')
    const out = []
    let last = 0
    for (const m of folded.matchAll(re)) {
        if (m.index > last) out.push(source.slice(last, m.index))
        out.push(<mark key={m.index} className="rounded-sm bg-amber-100 text-stone-900">{source.slice(m.index, m.index + m[0].length)}</mark>)
        last = m.index + m[0].length
    }
    if (last === 0) return source
    if (last < source.length) out.push(source.slice(last))
    return out
}

const SUB_LABEL = { casebook: 'Ruling' }

// Memoised: paging in the next 40 rows must not re-render the ones already shown.
const SearchResultRow = memo(function SearchResultRow({ result, term, showEnv }) {
    return (
        <Row
            stripe={false}
            title={
                <p className="text-sm font-semibold leading-snug break-words text-stone-900 sm:text-[15px]">
                    <Highlight text={result.title} term={term} />
                </p>
            }
            chips={showEnv && result.env ? <Chip>{ENV_LABEL[result.env] ?? result.env}</Chip> : null}
        >
            {result.content && (
                <p className="mt-1 text-sm leading-relaxed break-words text-stone-600">
                    <Highlight text={result.content} term={term} />
                </p>
            )}
            {result.subContent && (
                <div className="mt-2 border-l-2 border-stone-300 pl-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">{SUB_LABEL[result.type] ?? 'Notes'}</p>
                    <p className="mt-0.5 text-sm leading-relaxed break-words text-stone-800">
                        <Highlight text={result.subContent} term={term} />
                    </p>
                </div>
            )}
        </Row>
    )
})

export default SearchView
