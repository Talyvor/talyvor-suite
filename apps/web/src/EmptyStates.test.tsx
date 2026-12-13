import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

// EmptyStates.test.tsx — EVERY EMPTY STATE IS ENUMERATED FROM THE SOURCE AND MUST NAME A NEXT ACTION.
//
// THE DEFECT. A new signup sees empty states before it sees anything else, and this product's
// empty states describe an ABSENCE: "No members in this workspace yet." True on every new
// workspace, and it leaves the reader unable to tell working from broken from waiting-on-me.
// Two of them were fixed by hand (Overview's earnings and activity rows) and pinned in
// ClaimsAudit.test.tsx — as TWO NAMED STRINGS.
//
// ⚠ WHY THAT PINNING WAS NOT ENOUGH, AND WHY THIS FILE ENUMERATES INSTEAD. A curated list of
// strings guards the strings someone thought of. It said nothing about the seven other empty
// states shipping in the same app, and it would say nothing about the eighth. The same trap was
// closed twice already in this project by making the CODE the input rather than a list: the
// dead-class sweep asks Tailwind which classes are real, and the compose reach guard enumerates
// variables from config instead of from a curated array. This does that for copy — it finds the
// empty states itself and refuses to pass on one nobody classified.
//
// ⚠ WHAT AN EMPTY STATE OWES THE READER, which is the rule applied below: it must say what would
// PUT something here, and where that is done. "Correct and unhelpful" is the failure mode; a
// sentence that only restates the emptiness is a sentence the user cannot act on.

const SRC = join(__dirname)
const UI_SRC = join(__dirname, '../../../packages/ui/src')

// ⚠ THE POPULATION WAS A WHITELIST AND IT MISSED A REAL SURFACE — MEASURED, NOT SUSPECTED.
// This read `const SCANNED = ['areas', 'components']` under the prose "Surfaces only. routes/ is
// legal copy and lib/ has no JSX", i.e. it stated an EXCLUSION and implemented an INCLUSION. The
// two are not the same boundary and one real surface fell in the gap: `apps/web/src/App.tsx`
// renders the catch-all "Nothing at this address — pick a section from the sidebar." — an empty
// state by this file's own detector, in neither routes/ nor lib/, and no rule here had ever been
// applied to it. Found by RECORDING every path this test opens (`node:fs` wrapped inside the
// vitest worker, `~/talyvor-queue/w11-population-census-4b2e.py`) rather than by reading the walk:
// 33 of the 102 production files under the two roots, and the walk's source says nothing about
// which 69 it never reached.
//
// ⚠ A PRUNE COULD NOT HAVE FOUND THIS AND THE DISTINCTION IS THE WHOLE POINT. Every census in
// this class deleted part of the tree and asked who reddened. A file that was NEVER in the
// population cannot be deleted from it, so the realistic rot — a screen landing under a path the
// walk does not reach — is invisible to that instrument. Measured directly instead
// (`... 4b2e.py handed arrival`): a new file at `apps/web/src/panels/CostPanel.tsx`, the exact
// shape areas/ components/ routes/ lib/ already have, was opened by SIX of the eight sweeps in
// this class and by neither this one nor emptyVsFault.test.ts.
//
// THE FIX IS THE INVERSION, NOT A SIXTH DIRECTORY NAME. The boundary is now what the prose always
// said — everything the product ships, minus exclusions that each carry their reason — so a new
// top-level directory is IN by default and a new EXCLUSION is what has to be argued for. Adding
// `'panels'` to a list would have armed the rule for panels/ and left the next directory exactly
// as blind, which is the shape tab-3a6d measured across this whole class.
const ROOTS = [SRC, UI_SRC]

// ⚠ EACH EXCLUSION IS A CLAIM AND EACH WAS RE-MEASURED, because two of them turned out not to be
// doing what their reason said.
//   · routes/  LOAD-BEARING. The detector really does fire four times there and all four are
//              legal prose, not empty states: Terms' "No refund policy exists in the code or in
//              this document.", Privacy's "Nothing else leaves.", and two more. Confirmed by
//              running this file's own EMPTY_STATE over routes/ — see the control at the bottom,
//              which pins one of them so the exclusion cannot go stale silently.
//   · lib/     INERT, and shipped saying so. `apps/web/src/lib` and `packages/ui/src/lib` hold
//              ZERO `.tsx` files, so a `.tsx`-only walk never reached them and this name has
//              never excluded anything. It stays because lib/ is where JSX would be wrong, not
//              because it is currently doing work.
const EXCLUDED = ['routes', 'lib']

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (!EXCLUDED.includes(name) && name !== 'node_modules') out.push(...walk(p))
    } else if (p.endsWith('.tsx') && !p.endsWith('.test.tsx')) out.push(p)
  }
  return out
}

/** Every surface the product ships, both packages, tests and the excluded directories out. */
function surfaces(): string[] {
  return ROOTS.flatMap(walk)
}

// Comments are stripped FIRST, for the reason ClaimsAudit documents: the corrections below are
// explained in comments that necessarily quote the wording they replaced, so a naive match finds
// the old copy in the note about removing it. Only what can reach a user is matched.
function flat(src: string): string {
  return src
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, ' ') // {/* JSX comment */}
    .replace(/\/\*[\s\S]*?\*\//g, ' ') //             /* block comment */
    .replace(/^\s*\/\/.*$/gm, ' ') //                    // line comment
    .replace(/\s+/g, ' ')
}

// ⚠ THE DETECTOR, AND ITS ONE DISCRIMINATOR. An empty state is a JSX TEXT NODE that opens by
// naming an absence. The leading `>` is what makes this a text node rather than an attribute —
// without it this also matches `<Section title="No uptime promise">`, which is a heading, not an
// empty state. Both directions are controlled at the bottom of this file.
const EMPTY_STATE = /> ?(No(?:thing)? [^<>{}]*?\.)/g

// A next action is either somewhere to GO (an in-app link or a control) or something to DO,
// stated as an imperative. Prose alone does not qualify: "No members yet, and that is expected"
// explains the absence without telling anyone what changes it.
const GOES_SOMEWHERE = /to="\/|<Link\b|<button\b|onClick=/
const TELLS_YOU_WHAT_TO_DO =
  /\b(create|point|invite|add|ask|connect|choose|send|open|start|widen|pick|turn it on|turn on|appears? (?:here )?when|appears the moment|lands? in)\b/i

// ⚠ EXEMPTIONS, IN TWO KINDS, BECAUSE THEY ARE TWO DIFFERENT CLAIMS. Collapsing them into one
// "ignore this" list would hide which sentences the rule was applied to and lost, and which the
// detector simply mis-identified. Both are keyed by the sentence itself, so rewording retires the
// exemption and forces the decision to be made again rather than inheriting it.

// (a) The detector was WRONG — this is not an empty state at all. Every entry here is a known
// limit of a text-shape heuristic, recorded rather than tuned away: narrowing the pattern until
// these disappear is how a detector stops finding the real ones too.
// Empty since B28.10 reworded its one entry, Sharing's "Nothing new produced here is shared.", so it
// no longer opens with the "Nothing" the detector keys on.
const NOT_AN_EMPTY_STATE: Record<string, string> = {
  // B57.98 — what a declined or expired recurring plan did, said after the person decided: an outcome, not an empty list.
  'Nothing is set up, and nothing is paid.': 'the outcome of declining a plan, or of letting it expire (RecurringPlan.tsx)',
}

// (b) It IS an empty state and it genuinely has no next action to name.
//
// ⚠ THIS TABLE IS EMPTY, AND EMPTYING IT IS THE POINT RATHER THAN A TIDY-UP. Its one entry was
// 'No description.' on the Track ticket, exempted because "the action that would fill it (edit the
// description) needs the editor W2.3 has not built". W1.1.8 rebuilt that screen and the sentence is
// gone: the empty description now says what a description is FOR and offers a button that opens the
// editor and puts the caret in it. The reason had in fact been stale for longer than the sentence —
// the editor landed on IssueDetail with the ticket itself — and nothing could say so, because an
// exemption's REASON is prose while its KEY is checked. What retired it was the key going away.
//
// ⚠ AN EMPTY EXEMPTION TABLE IS NOT AN INERT ONE. The sweep below reads `EXEMPT`, which is still
// non-empty via (a), and the staleness check iterates whatever is in it; a future entry is caught
// by the same two rules. Left declared rather than deleted so the DISTINCTION between the two kinds
// of exemption survives — the comment above says why collapsing them hides which is which.
const NO_NEXT_ACTION: Record<string, string> = {
  'Nothing is in the plan yet.':
    'B69.29 — a shared plan with nothing chosen, on the page outside Talyvor (SharedPlan.tsx). The reader has no account and the page is read-only by design: only the plan’s owner chooses, in the agent’s chat, and “Join in Talyvor” is on the page beneath.',
  'No capability asks for terms on this deployment yet.':
    'B57.42 — Capability terms (CapabilityTerms.tsx) when Talyvor has published no terms: terms are written and published by Talyvor, so there is nothing the owner can do to put one here.',
  'Nothing moved in this period.':
    'B61.134 — a statement whose period had no line (AccountStatement.tsx), in Pocket Live DESIGN.md 16.2 and 16.6’s own words. The period is in the past or chosen; its four figures still show above, Download still works, and the next action — another period — is the Period card beside the paper.',
  'Nothing here.':
    'B27.30 — an empty STATUS COLUMN on a board (BoardColumns.tsx). On the public board the reader has no account and the board is read-only by design, so there is nothing for them to do; on the signed-in board an issue reaches a column by being moved, and the keys line under the board names `s` for that.',
}

const EXEMPT: Record<string, string> = { ...NOT_AN_EMPTY_STATE, ...NO_NEXT_ACTION }

type Found = { file: string; text: string; actioned: boolean; why: string }

/** Repo-relative, so a `packages/ui` surface reports as itself and not as `../../../…`. */
const rel = (file: string) => relative(join(SRC, '../../..'), file)

function findEmptyStates(): Found[] {
  const out: Found[] = []
  for (const file of surfaces()) {
    const src = flat(readFileSync(file, 'utf8'))
    for (const m of src.matchAll(EMPTY_STATE)) {
      const text = m[1].trim()
      // The window is the copy plus the markup immediately around it — a link sits inside the
      // same element, and an imperative sits inside the same sentence or the next one.
      const from = Math.max(0, m.index - 200)
      const window = src.slice(from, m.index + text.length + 400)
      const actioned = GOES_SOMEWHERE.test(window) || TELLS_YOU_WHAT_TO_DO.test(window)
      out.push({ file: rel(file), text, actioned, why: EXEMPT[text] ?? '' })
    }
  }
  return out
}

/**
 * ⚠ THE POPULATION IS NOW ASSERTED, BY A SECOND INSTRUMENT THAT CANNOT FAIL THE SAME WAY.
 * `import.meta.glob` is resolved by Vite at TRANSFORM time and touches `node:fs` not at all, so a
 * wrong root, a changed extension filter, a directory that stops being readable or a walk that
 * quietly stops descending cannot move both enumerations together. Compared BOTH DIRECTIONS: a
 * file Vite sees and the walk does not is a surface no rule here has been applied to, which is
 * the exact defect this file shipped with; a file the walk returns and Vite does not means the
 * walk has left its own roots.
 *
 * ⚠ THE CALL IS LITERAL ON PURPOSE — Vite rewrites `import.meta.glob` by matching the SYNTAX at
 * transform time, so hoisting the patterns into a variable typechecks and then dies at runtime.
 * The EXCLUDED directories are subtracted from the glob side in code rather than expressed as a
 * negative pattern, so the exclusion list is enforced once and read from one place.
 */
describe('the sweep reads every surface the product ships', () => {
  const globbed = Object.keys(
    import.meta.glob(['./**/*.tsx', '../../../packages/ui/src/**/*.tsx']),
  )
    .filter((k) => !k.endsWith('.test.tsx'))
    .map((k) => rel(join(SRC, k)))
    .filter((p) => !EXCLUDED.some((d) => p.includes(`/src/${d}/`)))

  it('finds a substantial tree across both roots, so an empty anchor cannot pass', () => {
    // Deliberately far below the count at 5d297e9 (51): this catches a root that resolves to
    // nothing, not a refactor that moves files. The set comparison is what catches a skip.
    expect(globbed.length).toBeGreaterThan(30)
  })

  it('the fs walk and Vite’s glob agree on the surface set, both directions', () => {
    const swept = new Set(surfaces().map(rel))
    const glob = new Set(globbed)
    expect(
      [...glob].filter((f) => !swept.has(f)).sort(),
      'Vite sees surfaces this walk never opens. Every rule below is applied to whatever the ' +
        'walk returns, so a file missing here is a screen whose empty states have never been ' +
        'checked — App.tsx was exactly that until 5d297e9.',
    ).toEqual([])
    expect(
      [...swept].filter((f) => !glob.has(f)).sort(),
      'the walk opened files Vite does not see. Either it left the two roots, or the two ' +
        'disagree about what a surface is.',
    ).toEqual([])
  })

  it('the routes/ exclusion is load-bearing and its reason is still true', () => {
    // ⚠ AN EXCLUSION NOBODY RE-MEASURES IS A HOLE WITH A COMMENT ON IT. routes/ is excluded
    // because the detector fires there on legal prose; this reads the real file and fails if
    // that stops being true, so the day Terms is rewritten the exclusion is re-decided rather
    // than inherited.
    const terms = flat(readFileSync(join(SRC, 'routes/Terms.tsx'), 'utf8'))
    expect(
      [...terms.matchAll(EMPTY_STATE)].length,
      'routes/Terms.tsx no longer trips the empty-state detector, so the stated reason for ' +
        'excluding routes/ no longer holds. Re-decide the exclusion instead of keeping it.',
    ).toBeGreaterThan(0)
  })
})

describe('empty states — a correct system that explains nothing reads as broken', () => {
  const found = findEmptyStates()

  // NON-VACUITY. A detector that finds nothing passes everything, which is the failure this
  // project has shipped three times. The count at the time of writing was 10 across 8 files;
  // a floor well under that catches a broken detector without breaking on every new screen.
  it('the detector actually finds the empty states', () => {
    expect(found.length).toBeGreaterThanOrEqual(8)
  })

  it('every empty state names a next action, or is exempt with a reason', () => {
    const unexplained = found.filter((f) => !f.actioned && !f.why)
    expect(
      unexplained.map((f) => `${f.file}: ${JSON.stringify(f.text)}`),
      'An empty state must say what would put something here, and where that is done. Add the ' +
        'next action to the copy, or add the sentence to EXEMPT with the reason it has none. ' +
        'Leaving it out is not neutral: this is the first screen a new signup reads.',
    ).toEqual([])
  })

  it('no exemption is stale', () => {
    const live = new Set(found.map((f) => f.text))
    for (const sentence of Object.keys(EXEMPT)) {
      expect(
        live.has(sentence),
        `EXEMPT names ${JSON.stringify(sentence)}, which no longer appears in any surface. ` +
          'A stale exemption guards nothing and reads as though it does.',
      ).toBe(true)
    }
  })

  it('every exemption carries a reason', () => {
    for (const [sentence, why] of Object.entries(EXEMPT)) {
      expect(why.trim().length, `EXEMPT[${sentence}] has no reason`).toBeGreaterThan(20)
    }
  })
})

// ⚠ POSITIVE CONTROLS. Same discipline as ClaimsAudit: a detector nobody tried to break is a
// detector nobody knows the shape of. These drive the real functions with synthetic sources.
describe('controls — the detector and the rule can both actually fail', () => {
  const scan = (src: string) => [...flat(src).matchAll(EMPTY_STATE)].map((m) => m[1].trim())

  it('finds a bare absence in a text node', () => {
    expect(scan('<div className="x">No widgets yet.</div>')).toEqual(['No widgets yet.'])
  })

  it('finds copy authored across several JSX lines', () => {
    expect(
      scan('<div>\n  No spaces in this workspace yet.\n</div>'),
    ).toEqual(['No spaces in this workspace yet.'])
  })

  it('does NOT fire on an attribute — the heading trap', () => {
    // routes/Terms.tsx really does have <Section title="No uptime promise">.
    expect(scan('<Section title="No uptime promise.">body</Section>')).toEqual([])
  })

  it('does NOT fire on a comment explaining copy that was removed', () => {
    expect(scan('{/* was: >No ledger entries yet. */}<div>fine</div>')).toEqual([])
  })

  it('an unactioned empty state is judged unactioned', () => {
    const src = '<div className="px-gutter">No members in this workspace yet.</div>'
    const m = [...flat(src).matchAll(EMPTY_STATE)][0]
    const w = flat(src).slice(0, m.index + 400)
    expect(GOES_SOMEWHERE.test(w) || TELLS_YOU_WHAT_TO_DO.test(w)).toBe(false)
  })

  it('an actioned empty state is judged actioned — by a link', () => {
    const src = '<div>No activity yet. <Link to="/setup">point a tool at it</Link></div>'
    expect(GOES_SOMEWHERE.test(flat(src))).toBe(true)
  })

  it('an actioned empty state is judged actioned — by an imperative', () => {
    const src = '<div>No keys yet. Create one above.</div>'
    expect(TELLS_YOU_WHAT_TO_DO.test(flat(src))).toBe(true)
  })

  it('explaining the absence without naming an action does NOT count as actioned', () => {
    const src = '<div>No members in this workspace yet, which is expected on a new workspace.</div>'
    expect(
      GOES_SOMEWHERE.test(flat(src)) || TELLS_YOU_WHAT_TO_DO.test(flat(src)),
    ).toBe(false)
  })
})
