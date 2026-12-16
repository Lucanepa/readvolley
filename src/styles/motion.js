/**
 * Shared motion vocabulary.
 *
 * Framer Motion's defaults are tuned for standalone elements, not for the
 * accordions and tab panels this app is built from: the default `layout`
 * spring has a long decelerating tail (a card took ~600ms to settle), and
 * animating `height: auto` picks up whatever easing the default tween uses.
 * Keeping the numbers in one place is what stops the app feeling uneven —
 * every reveal should take about a quarter of a second.
 *
 * Curves match the CSS tokens in index.css (--ease-out-strong etc.). Nothing
 * overshoots: this is a reading app, so motion is calm and critically damped.
 * Exits are shorter than entrances (150 ms vs 240 ms): leaving content should
 * get out of the way, arriving content should be seen.
 */

/** Strong ease-out: fast start, long settle. Entrances and anything user-triggered. */
export const EASE_OUT = [0.23, 1, 0.32, 1]
/** Ease-in-out for elements that move while staying on screen. */
export const EASE_IN_OUT = [0.77, 0, 0.175, 1]
const DURATION = 0.24
const EXIT_DURATION = 0.15

/**
 * The panel behind a tab. Opacity only, and short: the panel fetches its own
 * data on mount, so a longer transition ends up animating an empty box that
 * then reflows as the content lands. No exit animation either — waiting for
 * one to finish before the next panel appears is what made switching tabs
 * feel sluggish.
 */
export const tabPanelMotion = {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: 0.16, ease: EASE_OUT },
}

/**
 * Fade-through for switching between unrelated panels (a tab, a search filter
 * change): the new panel fades in and settles from 99% while the old one is
 * already gone, so two panels are never visible at once. Origin at the top so
 * the heading stays put.
 */
export const fadeThroughMotion = {
    initial: { opacity: 0, scale: 0.99 },
    animate: { opacity: 1, scale: 1 },
    style: { transformOrigin: 'top center' },
    transition: { duration: 0.18, ease: EASE_OUT },
}

/** A section that expands in place (height 0 <-> auto). */
export const accordionMotion = {
    initial: { height: 0, opacity: 0 },
    animate: { height: 'auto', opacity: 1 },
    exit: { height: 0, opacity: 0, transition: { duration: EXIT_DURATION, ease: EASE_OUT } },
    transition: { duration: DURATION, ease: EASE_OUT },
}

/**
 * For cards that grow in place via `layout`. The surrounding cards reflow with
 * them, so this wants to be over quickly rather than springing.
 */
export const expandTransition = { duration: DURATION, ease: EASE_OUT }

/** Content revealed inside an already-open container. */
export const revealMotion = {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: 0.2, ease: EASE_OUT, delay: 0.04 },
}

let pendingScroll = null

/**
 * Brings the header of a section the user just opened to the top of the
 * screen. Opening one section closes the previous one, which can sit above it
 * and shift everything up, so this waits for the accordion to settle first.
 */
export function scrollOpenedToTop(el) {
    if (!el) return
    clearTimeout(pendingScroll)
    pendingScroll = setTimeout(() => {
        const top = el.getBoundingClientRect().top
        if (top >= 0 && top < 80) return
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        window.scrollTo({ top: window.scrollY + top - 12, behavior: reduce ? 'auto' : 'smooth' })
    }, DURATION * 1000 + 40)
}
