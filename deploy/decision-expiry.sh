#!/usr/bin/env bash
#
# decision-expiry.sh — every deploy decision that rests on a premise, and a command that says
# whether that premise still holds.
#
# ── WHY THIS EXISTS ──────────────────────────────────────────────────────────
#
# Three decisions in one night were correct when made and wrong an hour later, because someone
# removed the constraint each was reasoned from. Nothing was careless: the premise was verified
# from source every time. The failure is structural — **the conclusion is written in timeless
# present tense and the premise is buried in the justification**, so a reader (including the
# author, later) meets the verdict and never re-derives what it rests on.
#
# A reopening condition written as prose is a description someone must remember to evaluate.
# This file makes each one a COMMAND. If a premise has moved, this exits non-zero and names the
# document section that is now void.
#
# ⚠ THIS IS THE WEAKEST OF THE THREE FORMS, AND IT IS USED ONLY WHERE THE STRONGER TWO CANNOT
# REACH. In order of strength:
#   1. A derived value that FAILS TO COMPILE when its premise goes. Gold standard — suite #59
#      made the shared-Docs disclosure a compile error rather than a silently-false string.
#   2. A TEST that fails. Second best, with one caveat learned the hard way (talyvor-docs):
#      the test must exercise the PRODUCTION path. An expiry driving a fake was neutralised
#      when the fake was adjusted for unrelated, locally sensible reasons.
#   3. A documented command — this file. It runs in CI, so it is not "someone remembers", but
#      it can only see what is greppable from this repo.
#
# ⚠ AND IT CANNOT SEE OTHER REPOSITORIES. Several of our decisions rest on premises in
# talyvor-track / talyvor-docs / talyvor-lens. Those are reported as UNCHECKABLE HERE — never as
# passes — with the repo and the check that would settle them. An expiry register that silently
# scores a cross-repo premise as "fine" would be the exact failure it exists to prevent.
#
# ⚠ AND IT WAS DOING EXACTLY THAT TO ITS OWN LOCAL HALF, through a door nobody was watching: a
# premise read out of a path THAT IS NOT THERE. Seven of these nine checks reported their
# premise as holding with their subject file moved aside — see `subject` below, which is the
# floor that closed it, and apps/web/src/expirySubjects.test.ts, which is what keeps it closed.
#
# Usage:  deploy/decision-expiry.sh          # CI runs this
#         deploy/decision-expiry.sh -v       # also print each premise as it is checked

set -uo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${repo_root}" || exit 2

verbose=false
[ "${1:-}" = "-v" ] && verbose=true

stale=0
checked=0
uncheckable=0

# ok DECISION WHERE PREMISE  — the premise held
ok() {
    checked=$((checked + 1))
    ${verbose} && printf '  ok        %s\n' "$1"
    return 0
}

# void DECISION WHERE CONSEQUENCE — the premise has moved
void() {
    stale=$((stale + 1))
    printf '\n  ⚠ STALE DECISION: %s\n' "$1"
    printf '    documented in: %s\n' "$2"
    printf '    consequence:   %s\n' "$3"
}

# cannot DECISION REPO CHECK — the premise lives somewhere this script cannot read
#
# ⚠ THE CHECK MUST BE ABLE TO SAY NO. The footer tells a deployer to run these in the named
# repo, so the whole uncheckable half is worth exactly what the commands are worth. Two shapes
# were MEASURED to exit 0 while the premise is false or unmeasured, and both were in this file:
#
#   · `go test <pkg> -run <filter>` prints "ok … [no tests to run]" — and under -v the word
#     "PASS" — and EXITS 0 when the filter matches NO test. The entry below about Track's
#     200+[] said `-run Unknown`, and talyvor-track's internal/member/ has no test whose name
#     contains "Unknown" (fifteen that do not, at 9cfad34). It had been reporting a pass from a
#     run of nothing, while the test that DOES assert that premise sat there under another name.
#   · `grep -c` exits 0 for any count ≥ 1, so a trailing `# expect 2` is enforced by whoever is
#     reading, not by the command.
#
# So: pipe `go test -v` into a check on the `--- PASS: <TestName>` line, and compare a count
# rather than trusting grep's status. apps/web/src/settleCommands.test.ts holds both rules.
cannot() {
    uncheckable=$((uncheckable + 1))
    printf '  UNCHECKABLE  %s\n' "$1"
    printf '               premise lives in: %s\n' "$2"
    printf '               settle it with:   %s\n' "$3"
}

# subject FILE DECISION — the premise below is read out of FILE. Returns non-zero, and records
# a STALE, when that path is not a readable non-empty file.
#
# ⚠ MOST CHECKS HERE ARE ABSENCE TESTS: they grep a path and VOID when the pattern is FOUND.
# `grep` exits 1 with no output both for "the pattern is not in that file" AND for "there is no
# such file" — so a subject that has MOVED reads exactly like a premise in perfect health.
#
# MEASURED at 9d3d6c8, not reasoned about (~/talyvor-queue/w11-expiry-vacuity-census-3f7a.py
# moved each subject aside in turn, restored in a `finally`, sha256-verified back): SEVEN of the
# nine locally-checkable decisions printed `ok` with the file their premise lives in gone, and
# FOUR of those runs exited 0 under "All locally-checkable premises still hold."
#
# ⚠ D3 IS THE ONE THAT SETTLES IT, because it did not merely mis-answer — it ERRORED and was
# scored as a pass. With the compose fragment gone `grep -c` wrote nothing, so `[ "" -ne 3 ]`
# printed `integer expression expected` and exited 2; a non-zero `[` sends the `if` down its
# ELSE branch, which is `ok "member sync wired — all 3 variables present"`. The check announced
# three variables it had not counted. (Its count is now range-checked too — see D3.)
#
# ⚠ A MISSING LOCAL PATH IS A STALE DECISION, NOT AN UNCHECKABLE. `cannot` is for premises that
# live where this repo cannot read. A local anchor that stopped resolving is a different event:
# the decision is still documented, the runbook still tells an operator to rely on it, and
# nothing is watching it any more. That is what `void` is for, and it is what makes CI red.
#
# Guarded by apps/web/src/expirySubjects.test.ts, which runs THIS file against a sandbox with
# one subject removed at a time and fails on any `ok` that survives its own subject.
subject() {
    [ -s "$1" ] && return 0
    stale=$((stale + 1))
    printf '\n  ⚠ UNREADABLE PREMISE: %s\n' "$2"
    printf '    subject file:  %s — missing, empty, or not readable\n' "$1"
    printf '    consequence:   %s\n' \
        "this decision is checked by grepping that path, and no file means no match. For an absence test no match is the shape of a premise that HOLDS, so this check would otherwise have scored a pass from an instrument that read nothing. Re-anchor it on the file's new location, deliberately."
    return 1
}

echo "== deploy decision expiry =="
echo

# ── D1 ───────────────────────────────────────────────────────────────────────
# DECISION: FULL-STACK-DEPLOY.md STEP 3a deletes the manual Docs membership seed.
# PREMISE:  the BFF does not pin a Docs workspace — every route resolves it from the session.
# If the pin returns, the seed is the only grant for the pinned workspace again and its
# deletion is void. (Also guarded, more strongly, by TestDocs_IsPerSessionNotPinned.)
if subject apps/bff/main.go "STEP 3a's deletion of the Docs membership seed"; then
    if grep -qE '^\s*docsWorkspaceID\b' apps/bff/main.go 2>/dev/null; then
        void "STEP 3a's deletion of the Docs membership seed" \
            "deploy/FULL-STACK-DEPLOY.md § '3a. Docs is PER-IDENTITY'" \
            "docsWorkspaceID is back on the BFF config ⇒ Docs is pinned again ⇒ RESTORE the seed step from git history, or every tester 403s on Docs."
    else
        ok "STEP 3a seed deleted — BFF holds no docsWorkspaceID"
    fi
fi

# ── D2 ───────────────────────────────────────────────────────────────────────
# DECISION: the runbook tells the operator to DELETE DOCS_WORKSPACE_ID from bff.env, and warns
#           that leaving it set is silently ignored.
# PREMISE:  the BFF has no boot refusal for it (unlike TRACK_WORKSPACE_ID).
# If a refusal is added, "silently ignored" becomes wrong in the dangerous direction: the
# operator would be told a stale line is harmless when it now prevents boot.
if subject apps/bff/main.go "the 'leaving DOCS_WORKSPACE_ID set is silently ignored' warning"; then
    if grep -q 'DOCS_WORKSPACE_ID must not be set' apps/bff/main.go 2>/dev/null; then
        void "the 'leaving DOCS_WORKSPACE_ID set is silently ignored' warning" \
            "deploy/README.md §4 table, deploy/bff.env.example, FULL-STACK-DEPLOY.md § 'Docs now DEPENDS ON TRACK'" \
            "the BFF now REFUSES DOCS_WORKSPACE_ID. A stale line no longer sits harmless — it stops the boot. Reword all three to 'refuses to start'."
    else
        ok "DOCS_WORKSPACE_ID is ignored, not refused — the warning is accurate"
    fi
fi

# ── D3 ───────────────────────────────────────────────────────────────────────
# DECISION: the member sync is wired ON, and the runbook's expected-noise section says silence
#           in the docs logs is a FAULT.
# PREMISE:  the compose fragment actually sets all three variables. SyncMembers returns SILENTLY
#           when unconfigured, so nothing else would report it.
if subject deploy/track-docs.compose.yaml "the member sync is ON, and log silence is a fault"; then
    n=$(grep -cE '^\s+(TRACK_MEMBER_SYNC_SECRET|DOCS_TRACK_MEMBER_SYNC_SECRET|DOCS_TRACK_URL):' deploy/track-docs.compose.yaml 2>/dev/null || true)
    # ⚠ A COUNT THAT IS NOT A NUMBER IS NOT A COUNT. `n` empty (grep could not read the file at
    # all) made `[ "${n}" -ne 3 ]` exit 2 — non-zero, so the `if` took the ELSE branch and this
    # check reported all three variables present. `subject` above closes the missing-file door;
    # this closes the door for every other way grep can fail to produce a number.
    case "${n}" in '' | *[!0-9]*) n=-1 ;; esac
    if [ "${n}" -ne 3 ]; then
        void "the member sync is ON, and log silence is a fault" \
            "deploy/FULL-STACK-DEPLOY.md § '3a' and § 'the member-sync lines'" \
            "the fragment sets ${n} of 3 sync variables (-1 = the count could not be read at all). SyncMembers no-ops SILENTLY, so the runbook's 'silence is a fault' is now backwards."
    else
        ok "member sync wired — all 3 variables present in the fragment"
    fi
fi

# ── D4 ───────────────────────────────────────────────────────────────────────
# DECISION: STEP 4 is an ADD, not a swap, and rollback is a binary swap alone.
# PREMISE:  the current BFF tolerates LENS_WORKSPACE_KEY / LENS_WORKSPACE_ID (reads neither,
#           refuses neither), so one env file boots either binary.
if subject apps/bff/main.go "STEP 4 'ADD, DO NOT DELETE' and the binary-swap-only rollback"; then
    if grep -qE 'LENS_WORKSPACE_(KEY|ID)' apps/bff/main.go 2>/dev/null; then
        void "STEP 4 'ADD, DO NOT DELETE' and the binary-swap-only rollback" \
            "deploy/FULL-STACK-DEPLOY.md § 'STEP 4' and § 'Why the BFF env change is NOT one-way'" \
            "main.go now mentions LENS_WORKSPACE_KEY/_ID. If it READS them the variables are live again; if it REFUSES them, one file no longer boots both binaries and rollback needs an env restore."
    else
        ok "LENS_WORKSPACE_* inert on the BFF — one file boots either binary"
    fi
fi

# ── D5 ───────────────────────────────────────────────────────────────────────
# DECISION: the runbook's bundle checks read a version rather than grepping content, and the
#           tester-notice grep is kept only as a transitional fallback.
# PREMISE:  the build stamps a version into the bundle.
#
# ⚠ THIS READ `grep -q 'stampBuild' apps/web/vite.config.ts` AND WAS SATISFIED BY THE PARAGRAPH
# THAT DESCRIBES THE PLUGIN. Measured 2026-08-28 at 94b9899: with the plugin REMOVED FROM THE
# PIPELINE AND ITS DEFINITION DELETED, the doc comment at the top of that file — "stampBuild writes
# the commit this bundle was built from into the build output" — still matched, and this check
# printed `ok` under "All locally-checkable premises still hold." It is the same failure D7's
# header records ("the test file and these very comments satisfy" it) and the one D9's header
# records ("a guard that cannot tell a mention from a setting"), on the file D9 strips comments
# out of, and it was the only check of the four positive ones that had never had the lesson
# applied. apps/web/src/expiryLiveCode.test.ts is what keeps it applied.
#
# ⚠ AND THE DEFINITION ALONE IS NOT THE PREMISE — the plugin has to be IN THE PIPELINE. Deleting
# `stampBuild()` from `plugins: [...]` and leaving the function defined stops the stamp landing
# while a definition-only check still says yes, so both halves are asserted.
#
# ⚠ TWO MECHANISMS STAND HERE AND EITHER ALONE IS SUFFICIENT — MEASURED WHEN A CONTROL CAME BACK
# GREEN AND WAS DIAGNOSED RATHER THAN SCORED (~/talyvor-queue/w17-commentblind-controls-d7q2.py).
# Removing the comment-strip alone moves NO verdict, because every comment form puts a non-space
# character before the token and `^[[:space:]]*` already refuses it; removing the anchors alone
# moves no verdict either, because the strip has already dropped the line. So neither
# single-mechanism control can fail, and the only whole-fix control is C1a, which reverts this
# block to the one line it shipped with. The strip is kept rather than deleted as dead weight
# because D9 reads this same file the same way and the two should not diverge in method — but it
# is redundant TODAY, and that is written down so nobody mistakes it for the load-bearing half.
if subject apps/web/vite.config.ts "version comparison replaces the bundle content grep"; then
    _d5_src=$(grep -vE '^[[:space:]]*(//|/\*|\*)' apps/web/vite.config.ts 2>/dev/null)
    _d5_def=$(printf '%s\n' "${_d5_src}" | grep -cE '^[[:space:]]*function stampBuild\(')
    _d5_use=$(printf '%s\n' "${_d5_src}" | grep -cE '^[[:space:]]*plugins:.*stampBuild\(')
    case "${_d5_def}" in '' | *[!0-9]*) _d5_def=0 ;; esac
    case "${_d5_use}" in '' | *[!0-9]*) _d5_use=0 ;; esac
    if [ "${_d5_def}" = 0 ] || [ "${_d5_use}" = 0 ]; then
        void "version comparison replaces the bundle content grep" \
            "deploy/FULL-STACK-DEPLOY.md § 'STEP 6d'" \
            "$( [ "${_d5_def}" != 0 ] || echo 'vite.config.ts no longer DEFINES stampBuild in live code. ' )$( [ "${_d5_use}" != 0 ] || echo 'vite.config.ts no longer lists stampBuild() in its plugins array, so the plugin is defined and never runs. ' )dist/version.json is not emitted and every version-based check silently reads nothing."
    else
        ok "bundle stamping present — version checks are readable"
    fi
fi

# ── D6 ───────────────────────────────────────────────────────────────────────
# DECISION: the deploy builds through scripts/build-release.sh in BOTH places (STEP 2 and the
#           redeploy section), so CI's stamp guard covers the path humans actually run.
# PREMISE:  no hand-rolled build survives in the runbook.
if subject deploy/README.md "the runbook builds only through scripts/build-release.sh"; then
    if grep -qE '^\s*\(\s*cd apps/bff && .*go build|^\s*pnpm --filter @talyvor/web build' deploy/README.md 2>/dev/null; then
        void "the runbook builds only through scripts/build-release.sh" \
            "deploy/README.md § '2. Build' and § 'Redeploying after a merge'" \
            "a hand-rolled build is back in the runbook. It does not stamp, so CI's guard passes while the deployed artifacts are unidentifiable."
    else
        ok "no hand-rolled build in the runbook"
    fi
fi

# ── D7 ───────────────────────────────────────────────────────────────────────
# ⚠ THIS CHECK HAS BEEN INVERTED, and the inversion is the point rather than a tidy-up.
#
# D7 was written FORWARD-LOOKING: it fired the moment `member-sync` appeared in apps/bff, to
# catch the exact case where nothing is failing when a document becomes stale. It worked —
# it fired on the commit that landed the nudge, naming the section to rewrite. 3a-bis has now
# been rewritten and the decision it guarded ("a first-visit 403 lasting up to 15 minutes,
# fixed by restarting Docs") is VOID.
#
# But a fire-once trigger cannot be left in place after it fires: it can never go green again,
# so it would either be silenced — which this script's own footer forbids — or normalised into
# a permanently-red step everyone learns to scroll past. Deleting it is just as wrong: the
# claim in 3a-bis got STRONGER, not weaker. It used to warn about a wait; it now PROMISES
# there is none, and a promise is the more expensive thing to have go quietly false.
#
# So D7 now guards the new decision, in the opposite direction:
#
# DECISION: STEP 3a-bis tells the operator membership lands AT LOGIN — no wait, no restart —
#           and that a first-visit 403 is therefore a fault to investigate, not a known wait.
# PREMISE:  the BFF actually calls Docs' on-demand member-sync at login.
#
# If that call is ever removed, refactored out, or renamed, the runbook silently goes back to
# promising something nobody delivers — and the failure is invisible, because the 2-minute
# sweep still makes it eventually work. An operator would be told to chase a misconfiguration
# that is not there. Both halves are checked, so the document and the code cannot drift apart
# in either direction.
#
# ⚠ THE CODE-SIDE DETECTOR IS NARROW ON PURPOSE, and it was WRONG on the first attempt. It
# matched `member-sync` anywhere in apps/bff/*.go, which the test file and these very comments
# satisfy — so deleting the production call left the check GREEN. It was caught by deliberately
# breaking it rather than by reading it: a guard nobody has watched fail is not known to guard.
# It now matches the CALL, in non-test source only. Keep it that way: widening it back to a
# word that appears in prose restores the hole.
#
# ⚠⚠ AND THAT NARROWING CLOSED THE PROSE DOOR AND LEFT THE COMMENTED-OUT-CALL DOOR OPEN, WHICH
# IS THE SAME DOOR. Measured 2026-08-28 at 94b9899: comment out the whole `if trackWS != ""`
# block in apps/bff/auth.go — it still COMPILES and `go vet` is clean — and `grep -qF
# 'a.nudgeDocsMemberSync('` matches the disabled call exactly as well as the live one did.
# `_d7_code=1`, this check printed `ok`, and the register exited 0 saying every locally-checkable
# premise holds, while the login-time nudge 3a-bis PROMISES was gone. The product IS defended —
# the BFF test TestDocsNudge_FailureDoesNotAbortLogin fails on that same mutation — so what was
# blind is this register, whose whole job is to tell a deployer the premise still holds.
# Comment lines are dropped before the match now, the way D9 already does it, and
# apps/web/src/expiryLiveCode.test.ts is what keeps both halves honest.
#
# ⚠⚠⚠ AND THE FIRST FIX FOR IT WAS `grep -v … | grep -qF …`, WHICH IS GREEN ON macOS AND RED ON
# LINUX, SO A FULL LOCAL GAUNTLET PASSED AND CI CAUGHT IT. This script sets `-o pipefail`. GNU
# grep's `-q` exits the moment it matches; the upstream `grep -v` is then killed by SIGPIPE, the
# pipeline's status is 141, and `&& _d7_code=1` never runs — so D7 VOIDED on a healthy premise
# and took the whole register to exit 1. BSD grep reads to EOF, so the identical pipeline returns
# 0 on a workstation. Measured both ways in a debian:bookworm-slim container against this repo:
# 141 with pipefail, 0 without it, 0 on macOS. THE RULE: under `pipefail`, never read the STATUS
# of a pipeline that ends in `grep -q` — count with `grep -c`, which reads to EOF, and compare
# the number. That is what this file's own `cannot` header has always said about `grep -c`, for
# a different reason, and it is now true for two. The shape is guarded statically in
# apps/web/src/expiryLiveCode.test.ts so the next one is caught before CI rather than by it.
#
# ⚠ ONLY THE DOCUMENT HALF TAKES A `subject` GATE, and that is a statement about the two halves
# rather than an omission. The code half is a GLOB over apps/bff/*.go looking for the CALL: it
# already fails closed, because a glob that matches nothing leaves `_d7_code=0` and voids. The
# document half names ONE path, which is the shape that cannot tell a missing file from a
# rewritten section — and the void it would otherwise print blames the wording for the absence
# of the whole document, which is the wrong diagnosis by exactly the distance that costs a
# reader an hour.
#
# ⚠ AND THE CODE HALF READS apps/bff/auth.go ONLY, since B26.21 put a second call in
# track_tenant.go (the nudge for a workspace first resolved after login). The promise is the
# LOGIN-time call; a glob over every file would stay green with that one commented out. A
# missing auth.go reads as zero hits and voids, so it still fails closed.
if subject deploy/FULL-STACK-DEPLOY.md "STEP 3a-bis's promise that membership lands at login"; then
    _d7_code=0; _d7_doc=0
    for _f in apps/bff/auth.go; do
        _d7_hits=$(grep -vE '^[[:space:]]*(//|/\*|\*)' "$_f" 2>/dev/null |
            grep -cF 'a.nudgeDocsMemberSync(')
        case "${_d7_hits}" in '' | *[!0-9]*) _d7_hits=0 ;; esac
        [ "${_d7_hits}" != 0 ] && _d7_code=1
    done
    grep -qF 'membership row exists' deploy/FULL-STACK-DEPLOY.md 2>/dev/null && _d7_doc=1
    if [ "$_d7_code" = 1 ] && [ "$_d7_doc" = 1 ]; then
        ok "3a-bis promises login-time membership, and the BFF delivers it"
    elif [ "$_d7_code" = 0 ] && [ "$_d7_doc" = 1 ]; then
        void "STEP 3a-bis's promise that membership lands at login" \
            "deploy/FULL-STACK-DEPLOY.md § '3a-bis. THE FIRST-VISIT WINDOW'" \
            "the BFF NO LONGER calls Docs' on-demand member-sync, so the first-visit window is open again — but 3a-bis still says a 403 there is a fault to investigate. It would send an operator hunting a misconfiguration that does not exist, and the 2-minute sweep hides it by making the write succeed on a retry. Restore the call (apps/bff/docs_membersync.go) or rewrite 3a-bis to describe a wait again."
    else
        void "STEP 3a-bis does not describe the login-time nudge" \
            "deploy/FULL-STACK-DEPLOY.md § '3a-bis. THE FIRST-VISIT WINDOW'" \
            "the section no longer states that the membership row exists before the redirect completes. Either it was rewritten back to describing a wait while the code still nudges, or the wording this check anchors on moved — re-anchor it deliberately rather than loosening the match."
    fi
fi

# ── UNCHECKABLE FROM THIS REPO ───────────────────────────────────────────────
echo
cannot "Docs' roster prune stays scoped to source='track' (what makes a seed row safe, and what makes the prune safe to arm)" \
    "talyvor-docs internal/membership/store.go" \
    "[ \"\$(grep -vE '^[[:space:]]*//' internal/membership/store.go | grep -c \"AND source = 'track' AND email\")\" = 1 ] && { [ -n \"\${DOCS_TEST_DATABASE_URL:-}\" ] || { echo 'NOT A MOVED PREMISE: the SOURCE half above RAN AND HELD; the behavioural half is settled by a real-Postgres test and DOCS_TEST_DATABASE_URL is unset, so the run never reached it. Set it and re-run; see the repo README. Exit 3 is this prerequisite, exit 1 is the premise having moved.' >&2; exit 3; }; [ \"\$(go test ./internal/membership/ -run '^TestReconcileWorkspace_NeverPrunesRowsItDidNotSync\$' -v 2>&1 | grep -c '^--- PASS: TestReconcileWorkspace_NeverPrunesRowsItDidNotSync')\" = 1 ]; }   # in a talyvor-docs checkout. ⚠ THE FIRST VERSION OF THIS ENTRY WAS A BARE \`grep -q\` ON THE PHRASE source = 'track' AND IT EXITED 0 WITH THE PREMISE DELETED. Measured 2026-08-28 in a read-only git archive export at f64e967: remove the predicate from the prune's WHERE clause and the check stays green, because the PROVENANCE comment 59 lines earlier repeats the literal. That is the D7 trap this file records twice. It was also the ONLY entry in NO rule of apps/web/src/settleCommands.test.ts — no go test, no grep -o, no grep -c — so nothing there had ever run for it; R10 is what closes that. The source clause now drops comment lines, matches the SQL fragment rather than the bare phrase, and COMPARES A COUNT. The behavioural clause drives the upstream test that seeds a Docs-native member beside two Track-synced ones and fails if the prune takes it — the strong form this file's own header ranks second and a documented grep last."

cannot "Track answers 200+[] for an unknown workspace and has no 404 branch on /v1/service/members (why an unknown id cannot error the sync)" \
    "talyvor-track internal/member/handler.go" \
    "[ -n \"\${TRACK_TEST_DATABASE_URL:-}\" ] || { echo 'NOT A MOVED PREMISE: this one is settled by a real-Postgres test and TRACK_TEST_DATABASE_URL is unset, so the run never reached the premise. Set it and re-run; see the repo README. Exit 3 is this prerequisite, exit 1 is the premise having moved.' >&2; exit 3; }; go test ./internal/member/ -run TestServiceMembers_NonExistentWorkspace_EmptyAndAudited -v 2>&1 | grep -q '^--- PASS: TestServiceMembers_NonExistentWorkspace_EmptyAndAudited'   # in a talyvor-track checkout, against its test Postgres; that test asserts the 200 AND the [] body"

cannot "Docs enumerates workspaces from Track, not from its own content (the whole basis for deleting the seed)" \
    "talyvor-docs internal/trackintegration/enumerate.go" \
    "[ -n \"\${DOCS_TEST_DATABASE_URL:-}\" ] || { echo 'NOT A MOVED PREMISE: this one is settled by a real-Postgres test and DOCS_TEST_DATABASE_URL is unset, so the run never reached the premise. Set it and re-run; see the repo README. Exit 3 is this prerequisite, exit 1 is the premise having moved.' >&2; exit 3; }; go test ./internal/trackintegration/ -run TestSyncMembers_ReachesAWorkspaceWithNoContent -v 2>&1 | grep -q '^--- PASS: TestSyncMembers_ReachesAWorkspaceWithNoContent'   # in a talyvor-docs checkout, against its test Postgres — measured cold at df4a90d: without the guard above this exits 1 with ZERO bytes on stdout and stderr, because \`2>&1 | grep -q\` swallows the upstream test's own 'DOCS_TEST_DATABASE_URL is not set' paragraph"

cannot "one secret gates BOTH Track service endpoints (why MEMBER_SYNC_SECRET is a single .env key)" \
    "talyvor-track cmd/track/main.go" \
    "[ \"\$(grep -c 'cfg.MemberSyncSecret' cmd/track/main.go)\" = 2 ]   # ONE secret read at BOTH mount points — a count of 1 is the failure, and grep -c's own exit status cannot see it"

# ── THE PREMISE UNDER A CLAIM THIS PAGE DOES NOT MAKE, AND WHY IT IS HERE ────
# DECISION: areas/marketing/Landing.tsx withholds "the cost of an issue, a document or a change
#           lands in one ledger", and Landing.test.tsx pins the page's silence.
# PREMISE:  what Docs can say about a page's own AI cost is a LOWER BOUND.
#
# ⚠ THIS ENTRY EXISTS BECAUSE THE PREVIOUS PREMISE EXPIRED WITH NOTHING WATCHING IT. The reason
# written beside that assertion was "Docs tags its own Lens calls by FEATURE and never by page, so
# no per-page attribution exists to report", with a restore condition naming an upstream shape.
# MEASURED read-only at talyvor-docs 63b7ea6, three independent ways: the attribution test PASSES,
# migration 0018 adds pages.own_ai_cost_usd plus the page_ai_spend_events ledger, and
# cmd/docs/main.go wires the binder into the production engine. Docs attributes AI spend to a page
# today, and 0018's header names THIS page's sentence as the thing it was built to make true.
#
# ⚠ WHY NO TEST HERE COULD HAVE CAUGHT IT, which is what puts it in the uncheckable half rather
# than in form 1 or 2. The guard is an ABSENCE test over the rendered page: it asserts the sentence
# is not there. That is green for every possible state of talyvor-docs — no upstream change can red
# it, in either direction. The claim guard is right to be shaped that way (its job is to hold the
# page); the consequence is that the premise underneath it had no instrument at all.
#
# ⚠ THE COMMAND WAS RUN IN EVERY STATE, on a pristine `git archive` export of talyvor-docs 63b7ea6
# rather than in a working tree another session holds (~/talyvor-queue/w11-pagecost-premise-controls-3c5f.py):
#   both tests present and passing                                              EXIT 0
#   EachSinglePageOperationBindsItsPage renamed away — count 1, not 2           EXIT 1
#   the production binder unwired, so the binding test FAILS                    EXIT 1
#   the exclusion test renamed away — the LOWER-BOUND half alone going dark     EXIT 1
#   the bare `go test … -run` form this register forbids, on the renamed tree   EXIT 0
# The second-to-last line is the control: on a tree where the named test is gone, the forbidden
# shape still answers yes. Both names are matched because the premise has two halves — attribution
# EXISTS, and it is INCOMPLETE — and a command that checked only the first still reported EXIT 0 on
# the tree where the second had gone dark (measured, S4b).
#
# ⚠ THE FIRST DRAFT OF THIS COMMAND WAS FAIL-OPEN AND THE CONTROLS ARE WHY THAT IS NOT SHIPPED. It
# matched `TestAttribution_` as a PREFIX and passed the -run regex unanchored, so a test renamed to
# `…BindsItsPageRenamed` still matched -run, still printed `--- PASS: TestAttribution_…`, and still
# counted — the rename control it exists for reported EXIT 0. Both ends are anchored now: `^…$` on
# the filter and the FULL names, with the trailing space `go test` prints before the duration, on
# the count. The generic-prefix shape is a third measured hazard on top of the register's two.
cannot "a page's own AI cost is a LOWER BOUND — Docs DOES attribute AI spend per page (own_ai_cost_usd), and docs-ai-ask / docs-search are excluded by design, so 'the cost of a document' would be a floor sold as a total" \
    "talyvor-docs internal/ai/engine.go, internal/page/ai_spend.go, migrations/0018_page_own_ai_spend.sql" \
    "[ \"\$(go test ./internal/ai/ -run '^TestAttribution_(EachSinglePageOperationBindsItsPage|AskSpansPagesAndBindsNothing)\$' -v 2>&1 | grep -c -E '^--- PASS: TestAttribution_(EachSinglePageOperationBindsItsPage|AskSpansPagesAndBindsNothing) ')\" = 2 ] && [ \"\$(sed 's/--.*//' migrations/0018_page_own_ai_spend.sql | grep -oE 'ADD COLUMN IF NOT EXISTS own_ai_cost_usd [^;]*')\" = \"ADD COLUMN IF NOT EXISTS own_ai_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0\" ]   # in a talyvor-docs checkout; BOTH halves — attribution exists AND ask/search bind nothing — anchored at both ends because the prefix form counted a RENAMED test and reported the premise confirmed, and a count of 0, which is also what a deleted test produces, is the failure neither go test's nor grep -c's exit status can see. NEEDS NO DATABASE — measured cold TWICE at docs 313eb86 and df4a90d with every *_TEST_DATABASE_URL stripped from the environment: green. TestAttribution_* drives a recordingBinder and a lensStub and opens no connection, which is why this is the one go test entry here with no prerequisite guard, and why that arm of the rule is a measurement rather than an escape hatch. THE THIRD SUBJECT IS READ BY THE SECOND HALF, AND UNTIL 2026-08-27 IT WAS READ BY NOTHING: the two attribution tests drive a recordingBinder fake and a lensStub and open no connection, so migrations/0018 — declared as a subject of this premise because own_ai_cost_usd is the column the premise names — could be emptied AND deleted, against a FRESH database, with this command still exiting 0 (measured per (entry, subject) at docs 313eb86, ~/talyvor-queue/w171-subject-arming-census-j8w4.py: 51 pairs, 50 armed, this one inert). The comment strip is not decoration: own_ai_cost_usd appears FIVE times in this migration's prose, so a bare grep for the name is satisfied by a paragraph, and without \`sed 's/--.*//'\` a DDL line COMMENTED OUT still answers yes — the prose-satisfies-the-assertion failure this register has paid for twice already"

# ── THE MONEY ALLOW-LIST, AND WHY IT IS HERE RATHER THAN IN A TEST ───────────
# DECISION: apps/bff/billing.go keeps its OWN copy of Lens's accepted top-up sizes
#           (allowedTopUpCents), refuses anything else in amountAllowed BEFORE dialing Lens, and
#           serves the list to the screen from /api/lxc/topup-options so the UI can never draw a
#           button this BFF would reject.
# PREMISE:  Lens still accepts exactly those three sizes.
#
# ⚠ THE MITIGATION THIS ENTRY REPLACES WAS A RESTATEMENT WEARING THE WORD "PIN". billing.go's
# header said "a test pins the values against the Lens source". MEASURED: the test declared the
# same three literals in the same package and compared copy to copy — it read nothing of
# talyvor-lens, and no test here can. CI checks out this repository alone, so a guard that reads a
# sibling repo only when it happens to be present is inert in CI, which is exactly where it would
# have to fire. That is this register's own "weakest of the three forms" argument arriving from
# below: form 2 was unavailable, and calling it form 2 anyway is worse than admitting form 3.
#
# ⚠ THE OPEN DIRECTION IS THE APPEND, WHICH IS ALSO THE ONLY DIRECTION THE LIST IS DOCUMENTED TO
# MOVE IN. Both repos state the list is ADDITIVE-ONLY (an async payment can settle days after the
# session is created and the webhook re-checks the list, so removing a size would mark a
# legitimately-paid purchase anomalous). Removal is already covered at runtime — Lens answers 400
# and handleLXCCheckout reports allow-list drift naming both lists. An APPEND is silent in both
# repos: Lens sells a fourth size, this BFF refuses it before any dial, the screen never offers it,
# nothing goes red, and the only symptom is revenue that never arrives.
#
# ⚠ THE COMMAND WAS RUN IN A REAL talyvor-lens CHECKOUT IN EVERY STATE BEFORE BEING WRITTEN DOWN,
# because a prescription nobody has watched fail is not known to fail:
#   today's three sizes                                                        EXIT 0
#   the same command against an APPENDED fourth size — the arrival case        EXIT 1
#   the file absent: grep writes nothing to stdout, so `[ "" = 1 ]` is false   EXIT 1
#   the bare `grep -c … FILE` form this register forbids, same absent file     EXIT 2
# It greps the WHOLE declaration line for that reason: a pattern matching only the name would go
# on saying yes across the one change this premise exists to catch.
#
# apps/web/src/topUpMirrorRegister.test.ts keeps the amounts in this command equal to the amounts
# apps/bff/billing.go enforces. Without it a deployer can get a confident yes about a list this
# BFF does not use — a pass for the wrong question, which is worse than no entry at all.
cannot "Lens still offers \$10 / \$50 / \$100 as its one-click sizes and accepts any whole number of cents from \$10.00 to \$10,000.00 (the BFF copies the sizes into allowedTopUpCents and the bounds into minTopUpCents / maxTopUpCents, and refuses anything outside them before it dials Lens)" \
    "talyvor-lens internal/billing/billing.go" \
    "[ \"\$(grep -c '^var topUpPresets = \[\]int64{1000, 5000, 10000}\$' internal/billing/billing.go)\" = 1 ] && [ \"\$(grep -cE '^[[:space:]]+minTopUpCents int64 = 1_000\$' internal/billing/billing.go)\" = 1 ] && [ \"\$(grep -cE '^[[:space:]]+maxTopUpCents int64 = 1_000_000\$' internal/billing/billing.go)\" = 1 ]   # in a talyvor-lens checkout; the WHOLE declaration lines, so an APPENDED fourth size or a moved bound fails it — and a count of 0, which is also what an absent file produces, is the failure grep -c's own exit status cannot see. B5.1 replaced Lens's allowedTopUps with these three declarations."

# ── The palette's premise, and it is not in ANY repository ──────────────────
# DECISION: the console's dark theme IS the brand board of 4 Oct 2026 — canvas/surface/sidebar/
#           ink/muted/accent are its five colours byte for byte, raised and label its themed
#           tokens, with every divergence named in packages/ui site-parity.test.ts.
# PREMISE:  packages/ui/brand/tokens.json, the copy that test reads, is still the board.
#
# ⚠ THE BOARD LIVES IN THE BRAND PACKAGE (~/talyvor-queue/brand-v4), WHICH IS NOT A REPOSITORY.
# site-parity.test.ts guards OUR side — that tokens.ts still says what the in-repo copy says — and
# it cannot see the brand package move: a new board would leave the copy, the tokens and the test
# agreeing with each other and all three stale. Nothing in CI can read a path outside the checkout,
# so this is UNCHECKABLE here, and the command reads the board's values where the board is.
#
# Until B29.2 this premise named talyvor.higgsfield.app's served stylesheet instead, and its
# surface (#0B1220) was the one value the board does not share.
cannot "the console's dark palette IS the brand board's (canvas #060A12, surface #081220, ink #E6EEF7, muted #7E93AB, accent #3AD6C0)" \
    "brand-v4/tokens/tokens.json in ~/talyvor-queue — the brand package, not a repository" \
    "[ \"\$(grep -A3 -E '\"name\": \"(raised|label|brand-(obsidian|surface|teal|frost|muted))\"' ~/talyvor-queue/brand-v4/tokens/tokens.json | grep -oE '[0-9A-F]{6}' | tr '\\n' ' ' | sed 's/ \$//')\" = '0E1A2A FFFFFF 90ACC0 646B79 060A12 081220 3AD6C0 E6EEF7 7E93AB' ]   # the board's raised and label (dark, light), then its five colours, as packages/ui tokens.ts carries them. A miss means the board moved: copy it over packages/ui/brand/tokens.json and run site-parity.test.ts"

# ── D8 ───────────────────────────────────────────────────────────────────────
# DECISION: the login nudge sends the transit proof and NO identity headers.
# PREMISE:  Docs' /v1/service/ lane is exempt from membership authz but NOT from the gateway
#           secret. Added after the nudge 403ed in production for its entire life: it was
#           mounted behind authz, which refuses a request with no verified email, and the BFF
#           correctly sends none.
#
# ⚠ THE LOCAL HALF IS CHECKABLE AND IS THE ONE THAT BITES. Docs' authz 403s only on a MISSING
#   email and passes one resolving to zero memberships, so adding X-User-Email here would make
#   a future 403 disappear while re-coupling a service call to the user lane. That is the fix
#   someone reaches for at 2am, and this is what stops it.
#
# ⚠ THIS IS THE ONE WHERE THE MISSING-SUBJECT HOLE HAD TEETH, and it is why `subject` was added
# rather than the four cheaper checks being left alone. D7's code half asks whether the nudge is
# CALLED and globs the whole package for it; D8 asks what the nudge SENDS and names one file. So
# a refactor that moves the request construction out of apps/bff/docs_membersync.go — into the
# caller, into a shared client — keeps D7 green (the call is still somewhere in apps/bff/*.go)
# and leaves D8 grepping a path that no longer exists, which is a pass. The register would have
# gone on certifying "no identity headers" about code it could not see, on the lane whose whole
# point is that it carries none.
if subject apps/bff/docs_membersync.go "the Docs nudge is a SERVICE call carrying only the transit proof"; then
    if grep -qE 'X-User-(Email|Id|Teams)|X-Auth-Iss' apps/bff/docs_membersync.go 2>/dev/null; then
        void "the Docs nudge is a SERVICE call carrying only the transit proof" \
            "apps/bff/docs_membersync.go and talyvor-docs internal/gatewayauth/exempt.go" \
            "the nudge now sends an identity header. Docs' service lane resolves no identity, so this either does nothing or makes the call depend on the USER lane — which 403s for exactly the workspace this route exists to serve."
    else
        ok "the Docs nudge sends no identity headers — service lane, transit proof only"
    fi
fi

cannot "Docs' /v1/service/ lane skips membership authz but still requires the gateway secret" \
    "talyvor-docs internal/gatewayauth/exempt.go" \
    "[ -n \"\${DOCS_TEST_DATABASE_URL:-}\" ] || { echo 'NOT A MOVED PREMISE: this one is settled by a real-Postgres test and DOCS_TEST_DATABASE_URL is unset, so the run never reached the premise. Set it and re-run; see the repo README. Exit 3 is this prerequisite, exit 1 is the premise having moved.' >&2; exit 3; }; [ \"\$(go test ./internal/trackintegration/ -run 'TestServiceRoute' -v 2>&1 | grep -c '^--- PASS: TestServiceRoute')\" = 2 ]   # BOTH halves: accepts the BFF's exact request, AND still refuses without the proof — one passing is not the premise"

# ── THE SEVEN CROSS-REPO STRUCT MIRRORS, AND THE SENTENCE THAT STOOD IN FOR THEM ────
# DECISION: apps/web/src/areas/track/types.ts and apps/web/src/areas/docs/api.ts declare
#           TypeScript shapes for structs that live in talyvor-track and talyvor-docs, and every
#           screen and fixture in those areas is typed off them.
# PREMISE:  each interface, PLUS the upstream fields it declares it does not mirror, is still the
#           whole upstream struct.
#
# ⚠ THESE ENTRIES EXIST BECAUSE THE PREMISE WAS CARRIED BY A SENTENCE INSTEAD, AND THE SENTENCE WAS
# FALSE IN BOTH FILES. types.ts said "JSON-verbatim from talyvor-track @ a3bc7b2 … so the day the
# BFF proxies these routes, the fixture types are already the live types" while TrackIssue held 21
# of model.Issue's 30 json fields; `labels` and `sort_order` carry no omitempty, so they are on
# EVERY issue response. api.ts said "Shapes mirror talyvor-docs internal/model/model.go VERBATIM
# (field-for-field, at e0cf605) — the types already speak the upstream shape" while DocsPage held
# 29 of model.Page's 31, missing own_ai_cost_usd and total_ai_cost_usd, both without omitempty.
# Neither is a live bug: the BFF streams these bodies through and the extra keys are invisible to
# TypeScript. The PROMISE is what was false, and no change in this repository could falsify it.
#
# ⚠ WHY THIS IS THE WEAK FORM AND NOT A TEST, AGAIN. A test here would have to read a sibling
# repository. CI checks out this one alone, so it would be inert exactly where it must fire — the
# argument topUpMirrorRegister.test.ts measured for the money allow-list, arriving unchanged for
# shapes. apps/web/src/mirrorSubsetRegister.test.ts holds the half that IS local: the field set
# each command below asks about equals the interface's own fields plus its declared UPSTREAM-ONLY
# names. Without it a deployer can get a confident yes about a struct this repo does not believe
# in, which is a pass for the wrong question.
#
# ⚠ THE COMMAND IS A THIRD SHAPE, SO IT WAS RUN IN EVERY STATE BEFORE BEING WRITTEN DOWN — the
# register's two known hazards (`go test -run` matching nothing, `grep -c` trusted for its exit
# status) are both about a pipeline that answers yes having looked at nothing:
#   the struct as it is today                                                    EXIT 0
#   one field APPENDED to the struct — the arrival case                          EXIT 1
#   one field DELETED from the struct                                            EXIT 1
#   `omitempty` added to a field that had none — optionality is half the claim    EXIT 1
#   the struct RENAMED: sed matches nothing, "" is not the expected list          EXIT 1
#   the FILE absent: sed writes nothing to stdout, same comparison                EXIT 1
#   the forbidden shape — the same pipeline ending `| grep -q .` instead of comparing:
#     file absent EXIT 1, struct renamed EXIT 1 — so it is NOT blind where I predicted, because
#     sed keys on the struct name and prints nothing either way. It is blind to the three cases
#     this premise is actually about: a field APPENDED  EXIT 0, a field DELETED  EXIT 0, and an
#     omitempty that came or went  EXIT 0. The struct still prints tags, so the shape that reads
#     "did anything come out" confirms a field set that has moved underneath it — and the APPEND
#     is the documented arrival case. Comparing the captured list is the only form that sees it.
# LC_ALL=C is not decoration: the expected list is sorted in this repo by codepoint, and a
# collation that ignores `_` would order `created_at` against `creator_id` differently.
# ── WIRE VERSUS DECLARATION ──────────────────────────────────────────────────
#
# ⚠ EVERY MIRROR ENTRY BELOW EXTRACTS json TAGS OUT OF A STRUCT DECLARATION. THAT IS A PROXY FOR
# THE WIRE, AND MEASURED 2026-08-28 AT e4ba7f4 IT IS A PROXY WITH THREE HOLES — each of which
# COMPILES and leaves the extracted tag set byte-identical:
#
#   1. a custom MarshalJSON / UnmarshalJSON on the type, in a NEW file of the same package.
#      Verified end to end on talyvor-track model.Workspace in a read-only git archive export:
#      go build ./... exit 0, go vet clean, and the response becomes a single unrelated key —
#      EVERY DECLARED TAG GONE FROM THE WIRE — while the settle command still reported the mirror
#      as holding. (go test -short ./... on that export is identical to baseline; the
#      real-Postgres half was not run and is not claimed.)
#   2. an EXPORTED FIELD WITH NO json TAG. encoding/json puts it on the wire under its Go name,
#      and an extraction that reads json:"…" cannot see it. This is the likeliest of the three:
#      a field added in a hurry.
#   3. an EMBEDDED field, which promotes another type's fields — and its MarshalJSON — onto this
#      one without a single tag changing here.
#
# So each entry below carries two more clauses: FIELD LINES = TAGGED LINES inside the declaration
# window, which refuses 2 and 3, and NO (Un)MarshalJSON for that type in its package, which
# refuses 1. All fifteen HOLD on read-only exports of origin/main, and all forty-five mutations —
# three per entry, run against the command THIS FILE PRINTS rather than a reconstruction — are
# caught. A properly TAGGED field added to the struct does NOT red these two, which is correct:
# the tag-set comparison is what sees that, and it already did.
#
# ⚠ THE BOUNDARY, SO IT IS NOT OVERQUOTED: this makes the DECLARATION honest about itself. It
# still cannot see a handler that wraps the struct before writing it. The six request-body
# entries that extract from an ANONYMOUS struct at a route mount are out of population BY
# CONSTRUCTION — no method can attach to an anonymous type, so hole 1 cannot exist there.
#
# ⚠ ALL FIFTEEN CURRENTLY DECLARE ZERO CUSTOM MARSHALLERS, ZERO EMBEDDED FIELDS AND ZERO UNTAGGED
# FIELDS — censused before the clauses were written, so this fixes no live divergence. What was
# missing is that nothing would have noticed one. R11 in apps/web/src/settleCommands.test.ts is
# what stops a sixteenth mirror arriving without them.

cannot "TrackWorkspace mirrors talyvor-track Workspace — the workspace row the console renders from the ONE Track route the BFF proxies today" \
    "talyvor-track internal/model/model.go" \
    "[ \"\$(sed -n '/^type Workspace struct/,/^}/p' internal/model/model.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"created_at deleted_at,omitempty id logo_url name plan restorable_until,omitempty slug updated_at \" ] && [ \"\$(sed -n '/^type Workspace struct/,/^}/p' internal/model/model.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Workspace struct/,/^}/p' internal/model/model.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?Workspace\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/model | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-track checkout; the WHOLE json-tag set, so an ADDED field, a REMOVED one and an omitempty that came or went are each a mismatch ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."

cannot "TrackIssue mirrors talyvor-track Issue — the issue shape the list and detail screens read, and the one this subset was measured short on (labels and sort_order are on every response)" \
    "talyvor-track internal/model/model.go" \
    "[ \"\$(sed -n '/^type Issue struct/,/^}/p' internal/model/model.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"ai_cost_usd ai_tokens assignee_id,omitempty completed_at,omitempty created_at creator_id cycle_id,omitempty description due_date,omitempty field_values,omitempty ice_score,omitempty id identifier is_blocked,omitempty labels lens_feature milestone_id,omitempty number parent_id,omitempty priority project_id,omitempty relations,omitempty rice_score,omitempty sort_order status team_id time_tracked_sec,omitempty title updated_at workspace_id \" ] && [ \"\$(sed -n '/^type Issue struct/,/^}/p' internal/model/model.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Issue struct/,/^}/p' internal/model/model.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?Issue\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/model | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-track checkout; the WHOLE json-tag set, so an ADDED field, a REMOVED one and an omitempty that came or went are each a mismatch ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."

cannot "TrackComment mirrors talyvor-track Comment — the comment thread shape" \
    "talyvor-track internal/model/model.go" \
    "[ \"\$(sed -n '/^type Comment struct/,/^}/p' internal/model/model.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"author_id body created_at edited_at,omitempty id issue_id updated_at \" ] && [ \"\$(sed -n '/^type Comment struct/,/^}/p' internal/model/model.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Comment struct/,/^}/p' internal/model/model.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?Comment\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/model | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-track checkout; the WHOLE json-tag set, so an ADDED field, a REMOVED one and an omitempty that came or went are each a mismatch ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."

cannot "TrackTeam mirrors talyvor-track Team — the team shape behind the identifier this UI renders" \
    "talyvor-track internal/model/model.go" \
    "[ \"\$(sed -n '/^type Team struct/,/^}/p' internal/model/model.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"color created_at icon id identifier name updated_at workspace_id \" ] && [ \"\$(sed -n '/^type Team struct/,/^}/p' internal/model/model.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Team struct/,/^}/p' internal/model/model.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?Team\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/model | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-track checkout; the WHOLE json-tag set, so an ADDED field, a REMOVED one and an omitempty that came or went are each a mismatch ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."

# B4.1 — the Cycles screen reads model.Cycle, and apps/bff/track_cycles.go SENDS three of its tags
# (name, start_date, end_date) to Track's cycle Create, which decodes into model.Cycle. Verified at
# talyvor-track by running the command in a read-only export.
cannot "TrackCycle mirrors talyvor-track Cycle — the cycle shape the Cycles screen reads, and the three keys its create sends" \
    "talyvor-track internal/model/model.go" \
    "[ \"\$(sed -n '/^type Cycle struct/,/^}/p' internal/model/model.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"created_at end_date id name number start_date status team_id updated_at workspace_id \" ] && [ \"\$(sed -n '/^type Cycle struct/,/^}/p' internal/model/model.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Cycle struct/,/^}/p' internal/model/model.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?Cycle\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/model | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-track checkout; the WHOLE json-tag set, as the TrackTeam entry above, so a renamed name / start_date / end_date — a 400 on every create — is a mismatch here first."

# B4.2 — the Projects screen reads model.Project, and apps/bff/track_projects.go SENDS four of its
# tags (team_id, name, identifier, description) to Track's project Create, which decodes into
# model.Project. Verified at talyvor-track by running the command in a read-only export.
cannot "TrackProject mirrors talyvor-track Project — the project shape the Projects screen and the issue Project picker read, and the four keys its create sends" \
    "talyvor-track internal/model/model.go" \
    "[ \"\$(sed -n '/^type Project struct/,/^}/p' internal/model/model.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"created_at description id identifier name priority start_date,omitempty status target_date,omitempty team_id updated_at workspace_id \" ] && [ \"\$(sed -n '/^type Project struct/,/^}/p' internal/model/model.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Project struct/,/^}/p' internal/model/model.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?Project\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/model | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-track checkout; the WHOLE json-tag set, as the TrackTeam entry above."

# B27.30 — the Board screen reads issueboard.Share (the workspace's live board links), and
# apps/bff/track_boards.go SENDS one of its tags (project_id) to Track's link Create, which decodes
# into issueboard.Share. Verified at talyvor-track by running the command in the B27.30 checkout.
cannot "TrackBoardLink mirrors talyvor-track issueboard Share — the board-link shape the Board screen reads, and the one key its create sends" \
    "talyvor-track internal/issueboard/store.go" \
    "[ \"\$(sed -n '/^type Share struct/,/^}/p' internal/issueboard/store.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"created_at created_by id project_id,omitempty token workspace_id \" ] && [ \"\$(sed -n '/^type Share struct/,/^}/p' internal/issueboard/store.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Share struct/,/^}/p' internal/issueboard/store.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?Share\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/issueboard | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-track checkout; the WHOLE json-tag set, as the TrackTeam entry above, so a renamed project_id — a link that silently ignores its project — is a mismatch here first."

cannot "TrackMember mirrors talyvor-track memberView — the assignee-picker projection, mirrored twice in this repo (areas/track/types.ts and areas/lens/Members.tsx)" \
    "talyvor-track internal/member/mgmt_handler.go" \
    "[ \"\$(sed -n '/^type memberView struct/,/^}/p' internal/member/mgmt_handler.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"avatar_url email id name role \" ] && [ \"\$(sed -n '/^type memberView struct/,/^}/p' internal/member/mgmt_handler.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type memberView struct/,/^}/p' internal/member/mgmt_handler.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?memberView\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/member | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-track checkout; the WHOLE json-tag set, so an ADDED field, a REMOVED one and an omitempty that came or went are each a mismatch ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."

cannot "DocsSpace mirrors talyvor-docs Space — the space row SpaceList renders from the one live Docs read" \
    "talyvor-docs internal/model/model.go" \
    "[ \"\$(sed -n '/^type Space struct/,/^}/p' internal/model/model.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"color created_at created_by description icon id name private slug updated_at workspace_id \" ] && [ \"\$(sed -n '/^type Space struct/,/^}/p' internal/model/model.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Space struct/,/^}/p' internal/model/model.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?Space\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/model | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-docs checkout; the WHOLE json-tag set, so an ADDED field, a REMOVED one and an omitempty that came or went are each a mismatch ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."

# ⚠ THE ENTRY ABOVE COVERS AN AUTHZ KEY IT WAS NOT WRITTEN FOR, AND ONLY BECAUSE OF THE PREMISE
# THIS ONE PINS. `apps/bff/lens.go#docsSpaceCreateBody` overwrites `workspace_id` in the create-space
# body with the SESSION's workspace, because Docs authorizes THAT FIELD against membership and "the
# field an attacker edits should not exist in the request at all". The key it pins is a talyvor-docs
# key — and the only thing asking talyvor-docs about it is the Space mirror above, which pins
# `model.Space`'s tag set. That covers the create request ONLY because Docs' Create decodes into
# model.Space. Nothing recorded that, so the coverage was an accident nobody could see.
# ⚠ WHY IT MATTERS, MEASURED at suite `491eb21c` by calling docsSpaceCreateBody directly rather than
# reasoning about it — the pin is exact and the pass-through is total:
#   {"name":"Eng","workspace_id":"ws-ATTACKER"}  ->  {"name":"Eng","workspace_id":"ws-SESSION"}
#   {"name":"Eng","ws_id":"ws-ATTACKER"}         ->  {"name":"Eng","workspace_id":"ws-SESSION",
#                                                     "ws_id":"ws-ATTACKER"}
# Every key that is not `workspace_id` is forwarded VERBATIM, by design (decoding into a fixed struct
# would silently drop fields Docs supports). So on the day Docs authorizes on a DIFFERENTLY NAMED
# field, the BFF's pin lands on a key Docs ignores and the browser's own value under the new name is
# ALREADY being forwarded — the server-pinned authz field becomes client-controlled with no error
# anywhere. Docs' membership check still bounds it to workspaces the caller belongs to, which is
# precisely the residual the BFF comment names: "a user in two workspaces could still create in the
# wrong one". A rename of `model.Space` is caught by the mirror; a create handler that stops binding
# model.Space is caught HERE and by nothing else.
# ⚠ 5/5 controls against a real docs export: Create binding its OWN request struct -> RED (the exact
# fragility case) · Create renamed -> RED (empty capture) · handler.go emptied -> RED · a reworded
# SEC-4 comment -> GREEN. It pins the TYPE and the decode together, so a struct renamed in the
# declaration while the decode still reads it is a mismatch either way.
cannot "talyvor-docs' space CREATE binds model.Space, which is the ONLY reason the DocsSpace mirror above also covers the \`workspace_id\` apps/bff pins from the session — a create handler that binds its own request struct moves that authz key with the mirror still green, and apps/bff forwards every other key verbatim" \
    "talyvor-docs internal/space/handler.go" \
    "[ \"\$(sed -n '/^func (h \\*Handler) Create(/,/^}/p' internal/space/handler.go | grep -o 'var in model\\.[A-Za-z]*\\|Decode(&in)' | tr '\n' '|')\" = \"var in model.Space|Decode(&in)|\" ]   # in a talyvor-docs checkout; the decoded TYPE and the decode itself, together. An empty capture — which is what a renamed Create and an absent file both produce — fails this comparison rather than passing it, and that is the vacuity case a command reading an exit status cannot see"

cannot "DocsPage mirrors talyvor-docs Page — the page shape the tree and reader read, and the one that grew own_ai_cost_usd / total_ai_cost_usd while this repo said it mirrored the struct whole" \
    "talyvor-docs internal/model/model.go" \
    "[ \"\$(sed -n '/^type Page struct/,/^}/p' internal/model/model.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"ai_cost_usd content content_text cover_url created_at created_by depth doc_status,omitempty icon id is_template last_verified_at,omitempty last_viewed_at,omitempty linked_issues,omitempty locked locked_at,omitempty locked_by,omitempty own_ai_cost_usd page_type,omitempty parent_id,omitempty position slug space_id stale_after_days title total_ai_cost_usd updated_at updated_by verified_by,omitempty view_count workspace_id \" ] && [ \"\$(sed -n '/^type Page struct/,/^}/p' internal/model/model.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Page struct/,/^}/p' internal/model/model.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?Page\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/model | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-docs checkout; the WHOLE json-tag set, so an ADDED field, a REMOVED one and an omitempty that came or went are each a mismatch ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."

# ── THE PAGE-WRITE SEAM, WHERE THE MIRROR ABOVE READS AS COVERAGE AND IS NOT ──
# DECISION: apps/bff forwards the two Docs PAGE writes VERBATIM — docsCreatePage (POST
#           /v1/spaces/{s}/pages) and docsUpdatePage (PATCH /v1/spaces/{s}/pages/{p}), the last
#           two of the six `forwardProduct` calls that hand upstream the caller's own r.Body.
#           "Docs owns its schema, and re-encoding here would invent a second schema to drift
#           from." The browser therefore authors the wire: areas/docs/api.ts#updatePage sends
#           `title` and `content_text`, #createPage sends `title`.
# PREMISE:  those keys are still keys talyvor-docs will APPLY.
#
# ⚠ THE DocsPage MIRROR ABOVE DOES NOT COVER THE PATCH, AND IT LOOKS LIKE IT DOES. It pins
# `model.Page`'s json tags — but page Update does NOT decode into model.Page. It decodes into
# `map[string]any` and the gate is `updatableFields` in internal/page/store.go, a set the mirror
# never reads. The two disagree in BOTH directions and upstream says so in its own comment:
# `content_text` IS applied and is NOT in the allowlist (it is admitted by an explicit
# `k != "content_text"` exception), while `ai_cost_usd` is a model.Page tag that is deliberately
# NOT applicable. So the mirror can stay green over a page-write seam that has stopped writing.
#
# ⚠ WHAT A DRIFT COSTS HERE IS THE EDIT, AND THE CALLER IS TOLD NOTHING. Measured by reading the
# upstream store at docs `fd96dec7`: an un-allowlisted key is `continue`d — "DROPPED IN SILENCE
# rather than refused — the rest of the request still lands" — and when nothing survives the gate
# the method returns `s.GetByID(ctx, id)`, so Update answers **200 with the page body**. The
# handler's own `updates["updated_by"]` keeps `set` non-empty, which means the row's updated_at
# still moves: a save that stored nothing is indistinguishable from a save that worked, and the
# page even looks freshly touched.
#
# ⚠ THE EXCEPTION IS THE FRAGILE ONE ON PURPOSE. `content_text` is the ONLY key the suite's page
# editor writes (PageView.tsx), and it reaches the column through a hardcoded string exception in
# an allowlist loop — which is exactly what a tidy-up deletes. The queue's standing finding about
# this editor is that it writes the SEARCH PROJECTION rather than the document; that is a product
# DECISION (W2.3) and is not touched here. This entry is the narrower, undecided thing: whichever
# way that decision goes, nobody in either repo is asking whether the write still lands at all.
#
# ⚠ 12/12 controls, each predicted before it ran, against a disposable `git archive` export of
# talyvor-docs (the object store, never the working tree — that repo is held by another tab):
# exception removed -> RED (the defect) · an allowlist key renamed -> RED · a key ADDED -> RED ·
# updatableFields renamed -> RED · store.go emptied -> RED · **the comment that QUOTES the
# exception reworded -> GREEN**, the must-stay-green that forced the `!allowed &&` anchor: the
# obvious `grep -o 'k != "content_text"'` matches that comment line TOO and would have reddened
# on prose. Same matrix for the create binding. Harness: scripts/w171-docs-pagewrite-controls.py.
cannot "talyvor-docs page UPDATE applies updatableFields PLUS an explicit content_text exception — NOT model.Page's tag set, so the DocsPage mirror above is not the guard it reads as, and both keys areas/docs/api.ts#updatePage sends are in here (title by the allowlist, content_text by the exception alone)" \
    "talyvor-docs internal/page/store.go" \
    "[ \"\$( { sed -n '/^var updatableFields = map\\[string\\]struct{}{/,/^}/p' internal/page/store.go | grep -o '\"[a-z_]*\"'; grep -o '!allowed && k != \"content_text\"' internal/page/store.go; } | tr -d '\"' | LC_ALL=C sort | tr '\n' ' ')\" = \"!allowed && k != content_text content cover_url icon is_template linked_issues page_type parent_id position stale_after_days title updated_by \" ]   # in a talyvor-docs checkout; the allowlist AND the exception in ONE capture, so removing the exception is a mismatch exactly like renaming a key. An empty capture — a renamed updatableFields, an absent file — fails this comparison rather than passing it, which is the vacuity case a command reading an exit status cannot see"

cannot "talyvor-docs' page CREATE binds model.Page, which is the ONLY reason the DocsPage mirror above also covers the create REQUEST — a create handler that binds its own request struct moves that shape with the mirror still green, and apps/bff#docsCreatePage forwards every key verbatim" \
    "talyvor-docs internal/page/handler.go" \
    "[ \"\$(sed -n '/^func (h \\*Handler) Create(/,/^}/p' internal/page/handler.go | grep -o 'var in model\\.[A-Za-z]*\\|Decode(&in)' | tr '\n' '|')\" = \"var in model.Page|Decode(&in)|\" ]   # in a talyvor-docs checkout; the decoded TYPE and the decode itself, together — the same shape as the space-create entry above, for the sibling route nobody added when that one was added"

# ⚠ THE THIRD PAGE ROUTE, AND ITS CLAIM IS A DELETE RATHER THAN A SEND — WHICH IS WHY IT WAS THE
# ONE LEFT. apps/bff/lens.go#docsSpacePages relays the page LIST through `stripPageContentList`,
# which does `delete(row, "content")` and `delete(row, "content_text")` on every row. Those two
# literals are a claim about talyvor-docs' RESPONSE shape, and they are the only thing keeping
# every page's full ProseMirror document off the space tree.
#
# ⚠ NEITHER EXISTING GUARD COVERS IT, AND BOTH LOOK AS THOUGH THEY DO. apps/bff/products_test.go
# asserts the stripped body carries neither key — the right assertion over a FAKE Docs whose row
# this repository hardcodes, so both halves of the comparison live here and it is green whatever
# upstream serves. The DocsPage mirror above pins model.Page's tags, so a RENAME of `content` is
# caught — but NOT the list route ceasing to serve model.Page at all. `page.Handler.List` returns
# whatever `Store.List` returns, and a projection type added for the tree view (the ordinary
# reason to add one) leaves model.Page untouched, the mirror green, and both deletes matching
# nothing.
#
# ⚠ MEASURED, NOT REASONED, at docs fd96dec790454b133847a399be28704c0ce369ec — docs' own mounted
# route over a real pgvector Postgres, in a disposable `git archive` export (that repo was held by
# another tab and was never written to): GET /v1/spaces/{id}/pages -> 200, 10 rows, 6406 bytes, a
# 24-key row set carrying BOTH `content` and `content_text`, the seeded document text present
# VERBATIM in the unstripped body, and 5885 bytes after the BFF's two deletes. The premise holds
# today; nothing in this repo can see the day it stops, and the failure ships a document body
# rather than blanking a field.
#
# ⚠ THE COMMAND CAPTURES THE RETURN TYPE, NOT THE FUNCTION'S EXISTENCE. `grep -c 'Store) List('`
# answers 1 whether it returns []model.Page or []pageRow. Controlled against the export in all
# four directions: unchanged -> []model.Page (match) · return type -> []pageRow (EMPTY capture,
# mismatch) · List renamed (EMPTY capture, mismatch) · model.Page -> model.PageSummary
# ([]model.PageSummary, mismatch). An empty capture FAILS this comparison rather than passing it.
#
# ⚠⚠ AND FOR TWO MERGES THAT WAS ONLY HALF THE PREMISE, SO THE COMMAND EXITED 0 WHILE THE PREMISE
# WAS FALSE — the exact failure this file's own header names. The paragraph above says the other
# half out loud: "`page.Handler.List` returns whatever `Store.List` returns". That sentence IS a
# premise and the command did not read it. MEASURED at docs 806109b5 against a disposable
# `git archive` export, mutating the HANDLER and leaving the store alone:
#   a projection added in page.Handler.List  -> Store.List still returns []model.Page -> EXIT 0
#   page.Handler.List renamed                                                         -> EXIT 0
#   internal/page/handler.go DELETED                                                  -> EXIT 0
#   the store's value served through a second identifier (`shaped := forTree(out)`)   -> EXIT 0
# Four ways for the list route to stop serving model.Page rows with this register reporting that
# it still does — and model.Page's tags are untouched throughout, so the DocsPage mirror above
# stays green through all four as well.
# ⚠ THE CONSEQUENCE IS NOT A BLANKED FIELD, IT IS A DOCUMENT. Measured through the real
# apps/bff#stripPageContentList rather than reasoned about: a projected row carrying the page body
# under `body` went in at 120 bytes and came out at 120 bytes — both deletes matched nothing, no
# error, no 502, a 200 with the whole ProseMirror document on the space tree.
# ⚠ SO THE COMMAND NOW READS BOTH HALVES IN ONE COMPARISON, and both files are declared subjects
# because both are read. A `sed` command has no build graph to reach a file it does not name,
# which is why R6 in apps/web/src/settleCommands.test.ts no longer waves a `.go` subject through
# for a command that does not run `go test`. 10/10 controls, each predicted before it ran, both
# the old command and the new one against the same mutated export:
# ~/talyvor-queue/w171-pagelist-premise-controls-r5k9.py.
cannot "talyvor-docs' page LIST still serves model.Page rows — apps/bff/lens.go#stripPageContentList deletes content and content_text from every row BY NAME, and that redaction is the only thing keeping each page's whole ProseMirror document off the space tree; the DocsPage mirror pins the tags but not that this route still returns them" \
    "talyvor-docs internal/page/handler.go, internal/page/store.go" \
    "[ \"\$(sed -n '/^func (h \\*Handler) List(/,/^}/p' internal/page/handler.go | grep -o 'out, err := h\\.store\\.List(\\|writeJSON(w, http\\.StatusOK, out)' | tr '\\n' '|')\$(sed -n 's/^func (s \\*Store) List(.*) (\\(\\[\\]model\\.[A-Za-z]*\\), error) {\$/\\1/p' internal/page/store.go)\" = \"out, err := h.store.List(|writeJSON(w, http.StatusOK, out)|[]model.Page\" ]   # in a talyvor-docs checkout; BOTH halves of the premise in ONE comparison — the store call page.Handler.List makes, the identifier it hands to writeJSON, and Store.List's RETURN TYPE. A projection in EITHER layer, a rename of either function, or either file gone yields a capture that does not equal the expected string — including the empty capture, which is the vacuity case a command reading an exit status cannot see"

# ── THE REQUEST HALF OF THE SAME CLASS, AND IT IS THE HALF THAT SPENDS MONEY ─
# DECISION: this app builds the request body for three talyvor-docs AI routes (apps/bff/docs_ai.go)
#           and writes the fourth in the browser (areas/docs/api.ts#ask, forwarded verbatim).
# PREMISE:  the json keys it sends are still the keys those handlers BIND.
#
# ⚠ WHY THIS IS NOT COVERED BY THE RESPONSE MIRRORS ABOVE, AND WHY IT IS WORSE. A response shape
# that drifts renders a blank field. A REQUEST key that drifts is a 200 with a real billed
# completion that read NOTHING — measured on suggest-title, which binds `content` while its two
# siblings bind `text`: {"text":"Some real page text.","page_id":"pg-1"} → 200, 1 completion, 0
# user bytes. No status, error or response field separates that from a correct call.
#
# ⚠ AND THE THREE BFF TESTS THAT DECODE THE SENT BODY CANNOT SEE IT. They decode it through struct
# tags TRANSCRIBED INTO THIS REPO, so both halves of their comparison live here and an upstream
# rename leaves them green. Held to the bodies this repo actually sends by
# apps/web/src/aiRequestBodyRegister.test.ts, so a key changed here without changing the command
# below is a red rather than a question asked about a body nobody sends.
cannot "the summarise route sends what talyvor-docs Transform binds — action chooses what the workspace pays for, page_id is what the charge lands on" \
    "talyvor-docs internal/ai/handler.go" \
    "[ \"\$(sed -n '/^func (h \\*Handler) Transform(/,/^}/p' internal/ai/handler.go | grep -o 'json:\"[a-z_]*\"' | sed 's/json://;s/\"//g' | LC_ALL=C sort | tr '\n' ' ')\" = \"action page_id text \" ]   # in a talyvor-docs checkout; the WHOLE bind-tag set, so an ADDED key, a REMOVED one or a RENAMED one are each a mismatch — and on this route a wrong key is a 200 with a billed completion, not an error"

cannot "the translate route sends what talyvor-docs Translate binds — an omitted language is not a MISSING language, it is Engine.Translate's defaultLang and a billed completion in English" \
    "talyvor-docs internal/ai/handler.go" \
    "[ \"\$(sed -n '/^func (h \\*Handler) Translate(/,/^}/p' internal/ai/handler.go | grep -o 'json:\"[a-z_]*\"' | sed 's/json://;s/\"//g' | LC_ALL=C sort | tr '\n' ' ')\" = \"language page_id text \" ]   # in a talyvor-docs checkout; the WHOLE bind-tag set, so an ADDED key, a REMOVED one or a RENAMED one are each a mismatch — and on this route a wrong key is a 200 with a billed completion, not an error"

cannot "the suggest-title route sends what talyvor-docs SuggestTitle binds — this is the route whose key WAS wrong (#234): content here, text on both siblings, and upstream refuses neither" \
    "talyvor-docs internal/ai/handler.go" \
    "[ \"\$(sed -n '/^func (h \\*Handler) SuggestTitle(/,/^}/p' internal/ai/handler.go | grep -o 'json:\"[a-z_]*\"' | sed 's/json://;s/\"//g' | LC_ALL=C sort | tr '\n' ' ')\" = \"content page_id \" ]   # in a talyvor-docs checkout; the WHOLE bind-tag set, so an ADDED key, a REMOVED one or a RENAMED one are each a mismatch — and on this route a wrong key is a 200 with a billed completion, not an error"

# B2.3 — the editor's Write with AI builds this body. Verified at talyvor-docs 5994a3b by running
# the command below in a read-only export.
cannot "the write route sends what talyvor-docs Write binds — prompt is what gets written, context is the page it is written into, page_id is what the charge lands on" \
    "talyvor-docs internal/ai/handler.go" \
    "[ \"\$(sed -n '/^func (h \\*Handler) Write(/,/^}/p' internal/ai/handler.go | grep -o 'json:\"[a-z_]*\"' | sed 's/json://;s/\"//g' | LC_ALL=C sort | tr '\n' ' ')\" = \"context page_id prompt \" ]   # in a talyvor-docs checkout; the WHOLE bind-tag set, so an ADDED key, a REMOVED one or a RENAMED one are each a mismatch — and a wrong key here is an unattributed or context-free billed completion, not an error"

# ⚠ THE FIFTH ENTRY IS NOT AN AI ROUTE AND IS NOT IN THE AI FILE, WHICH IS WHY IT WAS MISSING.
# The four above were added by sweeping talyvor-docs' `internal/ai/handler.go`; the changelog body
# is built the same way, sent by the same BFF, and binds its keys in `internal/changelog/handler.go`
# — outside the population that sweep could see. `apps/web/src/aiRequestBodyRegister.test.ts` now
# derives the population from `json.Marshal(<Name>{` in apps/bff instead of from that file list.
#
# ⚠ WHAT A DRIFT COSTS HERE IS NOT A COMPLETION, IT IS A ROW. Measured by executing docs' own
# `changelog.Handler.Generate` at `8189d7b5`: `{"version":"v1.2.3","issue_ids":[]}` answers 201,
# performs ZERO Track lookups and writes a durable entry summarised "Generated from 0 issues" —
# and `…/changelog/entries/{id}/publish` pushes it to the workspace's public RSS feed. So a rename
# of `issue_ids` upstream does not error: the BFF's own empty-list refusal reads the BROWSER's key,
# not the wire's, and every generated entry silently becomes an empty release note.
cannot "the changelog generate route sends what talyvor-docs generateBody binds — a renamed issue_ids is a 201 that writes an empty, publishable release note rather than an error" \
    "talyvor-docs internal/changelog/handler.go" \
    "[ \"\$(sed -n '/^type generateBody struct/,/^}/p' internal/changelog/handler.go | grep -o 'json:\"[a-z_]*\"' | sed 's/json://;s/\"//g' | LC_ALL=C sort | tr '\n' ' ')\" = \"issue_ids version workspace_id \" ] && [ \"\$(sed -n '/^type generateBody struct/,/^}/p' internal/changelog/handler.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type generateBody struct/,/^}/p' internal/changelog/handler.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?generateBody\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/changelog | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-docs checkout; the WHOLE bind-tag set. workspace_id is bound upstream and DELIBERATELY not sent (Generate overwrites it from the page's context — measured), so it is declared UPSTREAM-BINDS-ONLY beside docsGenerateBody in docs_changelog.go (spelled without its directory ON PURPOSE: expirySubjects.test.ts reads every repo-relative path on a grep line as a path this command GREPS and demands a subject gate for it, and this command greps only the upstream file) and is part of the union this compares ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."

cannot "the ask body the browser writes is what talyvor-docs Ask binds — the BFF forwards it verbatim, so api.ts#ask IS the wire; upstream refuses every other spelling with 400 today, and that refusal can be withdrawn upstream" \
    "talyvor-docs internal/ai/handler.go" \
    "[ \"\$(sed -n '/^func (h \\*Handler) Ask(/,/^}/p' internal/ai/handler.go | grep -o 'json:\"[a-z_]*\"' | sed 's/json://;s/\"//g' | LC_ALL=C sort | tr '\n' ' ')\" = \"question \" ]   # in a talyvor-docs checkout; the WHOLE bind-tag set, so an ADDED key, a REMOVED one or a RENAMED one are each a mismatch — and on this route a wrong key is a 200 with a billed completion, not an error"

# ── THE SAME CLASS AGAIN, ONE PARAMETER WIDE, AND IT IS THE WORST SHAPE OF IT ─
# DECISION: apps/bff's Docs search route (docs_search.go) refuses a mistyped `type` with 400,
#           refuses a two-source page past 50 rows with 400, EXEMPTS the single-source path from
#           that ceiling, and rebuilds the query from exactly five keys rather than forwarding it.
# PREMISE:  five separate facts about talyvor-docs' search handler — its merged-row ceiling, the
#           five keys it reads, the three values it discriminates on, what it does with a fourth,
#           and where it applies the offset.
#
# ⚠ A QUERY PARAMETER IS THE WORST CASE OF THIS WHOLE CLASS AND THAT IS WHY THESE ARE HERE. A
# response shape that drifts renders a blank field. A request BODY key that drifts is a 200 with a
# billed completion that read nothing (#234). A query PARAMETER that drifts is worse than both:
# `r.URL.Query().Get` returns "" for a renamed key, and Docs then DEFAULTS `type` to `all` — so a
# renamed `type` upstream means a `type=semantic` search silently stops asking for the semantic
# half, and the answer is a 200 of full-text rows BYTE-IDENTICAL to a correct one. Semantic page
# search is one of W1.7's eight AI features and its half embeds the query through Lens on every
# call, so this sits on a metered path as well as a silent one.
#
# ⚠ ALL FIVE RUN TRUE TODAY, WHICH IS WHY THEY ARE ENTRIES AND NOT A FIX. MEASURED BY EXECUTING
# docs' OWN search handler at 8189d7b5 — a `git archive` scratch export; that repo was held by
# another tab and was NEVER written to — over a recording full-text store, a recording pgxDB and an
# httptest stand-in for the Lens embeddings endpoint, so "which half ran" is an observation:
#   type=banana / ALL / Fulltext / full-text → 200 {"results":[],"total":0}, ft NOT called, 0 embeds
#   type absent / type=all                   → ft(10, 0) AND one embedding
#   type=fulltext&limit=5&offset=7           → ft(5, 7)          — the offset reached SQL
#   type=semantic&limit=5&offset=7           → pgvector LIMIT 5 OFFSET 7
#   type=all&limit=5&offset=7                → ft(12, 0)         — merged, offset applied after
#   type=all&limit=10&offset=45              → ft(50, 0)         — the 50-row window
#   type=fulltext&limit=10&offset=90         → ft(10, 90)        — single-source pages past it
# INSTRUMENT CONTROL, because "the sixth key was ignored" and "the recorder sees no key at all" are
# the same line: type=semantic&space_id=sp-1 puts a non-nil space in the pgvector $4, while
# space=sp-1 and spaceId=sp-1 leave it nil.
#
# ⚠ AND THE COMMANDS WERE RUN IN EVERY STATE BEFORE BEING WRITTEN DOWN — 14 caught, 2
# predicted-green, 0 anomalies (~/talyvor-queue/w171-docssearch-register-controls-4b7e.py), each
# mutation restored in a `finally` and sha256-verified back. The two vacuity cases are the ones that
# matter: with the Search FUNCTION renamed, and with the handler file EMPTIED, every one of these
# exits non-zero rather than confirming a premise it never looked at.
#
# ⚠ ONE MEASURED BOUNDARY, WRITTEN HERE RATHER THAN LEFT TO BE TRUSTED. The `type` dispatch entry
# pins the SHAPE of docs' two arms, so an upstream `else` branch that runs a half for an
# unrecognised type leaves both arms untouched and that command GREEN. Predicted green, measured
# green (control B1). It catches an arm being inverted or re-aimed; it does not catch a third arm.
#
# apps/web/src/docsSearchRegister.test.ts keeps the values in these commands equal to the values
# docs_search.go actually enforces, and derives the populations — the wire keys from the route's own
# `out.Set` calls, the discriminator from its type map, the window from its constant, and the
# behavioural half from every refusal constant it declares — so a sixth parameter, a fourth type or
# a third refusal cannot be added with nothing asking talyvor-docs about it.
cannot "the 50-row merged window is talyvor-docs' own maxFetchRows — the ceiling apps/bff's two-source refusal is written against, and the number two repos may not disagree on silently" \
    "talyvor-docs internal/search/handler.go" \
    "[ \"\$(grep -o 'maxFetchRows *= *[0-9]*' internal/search/handler.go | tr -s ' ' | LC_ALL=C sort -u | tr '\n' '|')\" = \"maxFetchRows = 50|\" ]   # in a talyvor-docs checkout; the WHOLE assignment, so a moved number and a renamed constant are each a mismatch — and an empty capture, which is what an absent file also produces, is the failure grep's own exit status cannot see"

cannot "docs' search handler reads EXACTLY q / type / space_id / limit / offset — the premise under rebuilding the query instead of forwarding it, because a parameter upstream IGNORES comes back looking honoured" \
    "talyvor-docs internal/search/handler.go" \
    "[ \"\$(sed -n '/^func (h \\*Handler) Search(/,/^}/p' internal/search/handler.go | grep -o 'URL.Query().Get(.[a-z_]*.)' | tr -d '\"' | LC_ALL=C sort -u | tr '\n' '|')\" = \"URL.Query().Get(limit)|URL.Query().Get(offset)|URL.Query().Get(q)|URL.Query().Get(space_id)|URL.Query().Get(type)|\" ]   # in a talyvor-docs checkout; the WHOLE key set, so a SIXTH key, a renamed one and a deleted one are each a mismatch. A renamed key is not an error upstream: Get returns \"\" and the handler DEFAULTS, which is a 200 that read something else"

cannot "docs' search discriminates on exactly all / fulltext / semantic, and treats an ABSENT type as all — the closed set apps/bff answers 400 for anything outside of, with the empty default deliberately left to upstream so there is only one author of it" \
    "talyvor-docs internal/search/handler.go" \
    "[ \"\$(sed -n '/^func (h \\*Handler) Search(/,/^}/p' internal/search/handler.go | grep -o 'kind == .[a-z]*.' | tr -d '\"' | LC_ALL=C sort -u | tr '\n' '|')\" = \"kind == |kind == all|kind == fulltext|kind == semantic|\" ]   # in a talyvor-docs checkout; the leading empty member IS the absent-type default and is part of the premise. A FOURTH value accepted upstream while this repo still refuses it is a search nobody can run; a value dropped upstream is one this repo forwards to be ignored"

cannot "docs' search REFUSES an unrecognised type with a 400 of its own, before either dispatch arm — the fact apps/bff's refusal SENTENCE now states, and the reason its own 400 is belt-and-braces rather than the only one" \
    "talyvor-docs internal/search/handler.go" \
    "[ \"\$(sed -n '/^func (h \\*Handler) Search(/,/^}/p' internal/search/handler.go | grep -o 'kind != .[a-z]*.' | tr -d '\"' | LC_ALL=C sort -u | tr '\n' '|')\" = \"kind != all|kind != fulltext|kind != semantic|\" ] && [ \"\$(sed -n '/^func (h \\*Handler) Search(/,/^}/p' internal/search/handler.go | grep -c 'http.StatusBadRequest')\" = 2 ]   # in a talyvor-docs checkout. ⚠ THIS COMMAND REPLACED ONE THAT ANSWERED YES ABOUT A PREMISE THAT HAD BECOME FALSE, WHICH IS THE FAILURE THIS REGISTER'S HEADER NAMES. The old premise was 'an unrecognised type runs NEITHER half and answers 200', and its command pinned the two dispatch ARMS verbatim. talyvor-docs d54d375 added a refusal ABOVE those arms and left them untouched, so the command still EXITED 0 and reported the premise holding while upstream had started refusing. A command must test the premise, not a proxy for it. Verified BOTH DIRECTIONS against real history in read-only git archive exports: at d54d375 the set is 'kind != all|kind != fulltext|kind != semantic|' and the 400 count is 2 (EXIT 0); at 48c8336, the commit before, the set is EMPTY and the count is 1 (EXIT 1). The empty extraction FAILS the comparison rather than passing it, so a deleted refusal or a renamed Search cannot score a pass"

cannot "docs' search puts the offset into SQL for a SINGLE source and zeroes it only when both halves run — the premise under apps/bff exempting type=fulltext and type=semantic from the 50-row refusal, so deep paging keeps working on one source" \
    "talyvor-docs internal/search/handler.go" \
    "[ \"\$(sed -n '/^func (h \\*Handler) Search(/,/^}/p' internal/search/handler.go | grep -o 'twoSources := kind == .[a-z]*.\\|sqlOffset := offset\\|sqlOffset = 0\\|window = offset + limit' | tr -d '\"' | tr '\n' '|')\" = \"twoSources := kind == all|sqlOffset := offset|sqlOffset = 0|window = offset + limit|\" ]   # in a talyvor-docs checkout; the whole dataflow in order. If sqlOffset ever starts at 0, single-source deep paging silently returns page 1 forever and the exemption becomes wrong. It pins WHERE the offset goes, not WHETHER the key is read — that is the key-set entry's question, measured (control E2c)"

# ⚠ THE FIVE ENTRIES ABOVE ARE ALL ABOUT THE REQUEST. THIS ONE IS ABOUT THE ANSWER, AND IT IS THE
# ONLY CROSS-REPO CLAIM ON THIS ROUTE THAT A MONEY SENTENCE RESTS ON. The four request-side premises
# decide what gets ASKED; `source` decides what the screen is allowed to SAY it was billed for.
# MEASURED, not reasoned about, by driving the shipped card at suite `567e6d6a` with the dual-match
# literal renamed (`both` -> `hybrid`, which is exactly what an upstream rename produces on the wire):
#   source "both"   -> semantic:"ran"     -> "Embedding the query WAS a metered Lens call billed to
#                                            this workspace under docs-search"
#   source "hybrid" -> semantic:"unknown" -> "WHERE LENS IS CONFIGURED, embedding the query is a
#                                            metered call … Only a row from the semantic index
#                                            proves it happened here"
# So one renamed literal converts a definite charge into a conditional, on a search the workspace WAS
# billed for — and the hedge it falls back to explains itself with "Docs merges an unconfigured
# semantic search in as an empty list", which is FALSE on that very response. The classifier reads
# only the two positive literals, so a rename can never FABRICATE evidence; it silently DELETES it,
# which is the direction no screen can detect.
# ⚠ AND NO TEST IN THIS REPO CAN SEE IT, BY CONSTRUCTION. Censused at 567e6d6a: the dual-match
# literal appears six times in apps/web — three in search.ts (the union and the two classifier arms)
# and three in fixtures authored HERE (search.test.ts x2, searchDocs.test.tsx x1). Both halves of
# every comparison live in this repository, so the fixtures go on passing with the old literal while
# production receives the new one. That is what makes it a register entry and not a test.
# ⚠ MEASURED AND CURRENTLY TRUE, so it is recorded rather than pinned as a sixth claim: the `both`
# tag is decided by `simScore > 0` on a map lookup that returns 0.0 for a MISS, so it would lose a
# dual match whose similarity were exactly 0 — upstream's `similarityThreshold = 0.75`
# (internal/search/semantic.go:38) means a returned row is always >= 0.75, so the condition is sound
# today. This entry pins the emitted SET, not that condition; a re-aimed condition is a different
# question and is not asked here.
cannot "docs' search tags a row both halves matched \`both\` and a semantic-only row \`semantic\` — the two literals apps/web/src/areas/docs/search.ts turns into the semantic-evidence sentence AND the metered-cost sentence, so a rename upstream does not merely lose a label, it RETRACTS a money claim on a search that was billed" \
    "talyvor-docs internal/search/handler.go" \
    "[ \"\$(sed -n '/^func merge(/,/^}/p' internal/search/handler.go | grep -o 'src :*= \"[a-z]*\"\\|Source: *\"[a-z]*\"' | grep -o '\"[a-z]*\"' | tr -d '\"' | LC_ALL=C sort -u | tr '\n' '|')\" = \"both|fulltext|semantic|\" ]   # in a talyvor-docs checkout; the WHOLE set merge() can emit, so a RENAMED literal, a dropped one and a FOURTH one are each a mismatch (measured: both->hybrid, semantic->vectoronly, fulltext->keyword, and a fourth arm — all caught; a reworded comment — green). The quotes are matched EXPLICITLY rather than with the \`.\` wildcard the entries above use: \`Source: *.[a-z]*.\` also matches the UNQUOTED \`Source: src,\` line in the same function and yielded a phantom \`src,\` member on a pristine tree. An empty capture, which is what a renamed merge() and an absent file both produce, is the failure grep's own exit status cannot see"

# ── THE SAME CLASS, IN THE MONEY-READ FILE, AND ONE DELIBERATE DIVERGENCE ────
# DECISION: apps/web/src/lib/api.ts declares TypeScript shapes for four talyvor-lens structs, and
#           every balance, ledger row and spend figure this console renders is typed off them.
# PREMISE:  each interface, plus the fields it declares it does not mirror and the one field it
#           declares it spells differently, is still the whole upstream struct.
#
# ⚠ THE MEASUREMENT THAT PUT THEM HERE IS A NEGATIVE ONE, WHICH IS WHY THE ENTRIES AND NOT A DIFF.
# The seven entries above were added because two mirror headers claimed VERBATIM and were missing
# fields. Sweeping the same class found this file, whose header made the same claim — and at lens
# a04310a, LXCSnapshot, LedgerEntry and LXCLedgerEntry match their Go structs field for field.
# Nothing to fix in the shapes; everything to fix in the fact that nothing was watching them.
#
# ⚠ AND THE ONE REAL DIVERGENCE IS DELIBERATE AND WAS BEING CARRIED BY A PARAGRAPH. LensBalance
# spells held_balance_ulens `?:` against a Go field with no omitempty, because a Lens older than
# the change that added it omits the key and `?? 0` at the read sites is a deployment-skew
# tolerance. That is correct. It was recorded as prose in the GUARD's header — a hand exclusion
# inside the instrument written to stop trusting prose — and it is declared in lib/api.ts now, so
# the command below still asks Lens about the struct Lens actually has.
cannot "LXCSnapshot mirrors talyvor-lens LXCSnapshot — the pegged-token balance the Overview and Spend screens read" \
    "talyvor-lens internal/economy/dualtoken.go" \
    "[ \"\$(sed -n '/^type LXCSnapshot struct/,/^}/p' internal/economy/dualtoken.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"balance_ulxc lifetime_minted_ulxc lifetime_spent_ulxc usd_value_uusd workspace_id \" ] && [ \"\$(sed -n '/^type LXCSnapshot struct/,/^}/p' internal/economy/dualtoken.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type LXCSnapshot struct/,/^}/p' internal/economy/dualtoken.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?LXCSnapshot\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the WHOLE json-tag set, so an ADDED field, a REMOVED one and an omitempty that came or went are each a mismatch ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."

cannot "LXCLedgerEntry mirrors talyvor-lens LXCLedgerEntry — the pegged-token ledger row every spend figure on those screens is summed from" \
    "talyvor-lens internal/economy/dualtoken.go" \
    "[ \"\$(sed -n '/^type LXCLedgerEntry struct/,/^}/p' internal/economy/dualtoken.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"amount_ulxc balance_after_ulxc created_at description id metadata type workspace_id \" ] && [ \"\$(sed -n '/^type LXCLedgerEntry struct/,/^}/p' internal/economy/dualtoken.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type LXCLedgerEntry struct/,/^}/p' internal/economy/dualtoken.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?LXCLedgerEntry\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the WHOLE json-tag set, so an ADDED field, a REMOVED one and an omitempty that came or went are each a mismatch ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."

cannot "LensBalance mirrors talyvor-lens BalanceSnapshot — the LENS balance, whose held_balance_ulens this repo spells optional ON PURPOSE (declared UPSTREAM-SPELLING; a Lens older than the change that added it omits the key)" \
    "talyvor-lens internal/mining/cache_mining.go" \
    "[ \"\$(sed -n '/^type BalanceSnapshot struct/,/^}/p' internal/mining/cache_mining.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"balance_ulens held_balance_ulens lifetime_earned_ulens lifetime_spent_ulens updated_at workspace_id \" ] && [ \"\$(sed -n '/^type BalanceSnapshot struct/,/^}/p' internal/mining/cache_mining.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type BalanceSnapshot struct/,/^}/p' internal/mining/cache_mining.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?BalanceSnapshot\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/mining | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the WHOLE json-tag set, so an ADDED field, a REMOVED one and an omitempty that came or went are each a mismatch ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."

cannot "LedgerEntry mirrors talyvor-lens LedgerEntry — the LENS ledger row" \
    "talyvor-lens internal/mining/cache_mining.go" \
    "[ \"\$(sed -n '/^type LedgerEntry struct/,/^}/p' internal/mining/cache_mining.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"amount_ulens balance_after_ulens created_at description id metadata type workspace_id \" ] && [ \"\$(sed -n '/^type LedgerEntry struct/,/^}/p' internal/mining/cache_mining.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type LedgerEntry struct/,/^}/p' internal/mining/cache_mining.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?LedgerEntry\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/mining | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the WHOLE json-tag set, so an ADDED field, a REMOVED one and an omitempty that came or went are each a mismatch ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."

# W4.6.1 step 7 — the earnings read. ⚠ THE FIELD THIS TYPE EXISTS TO REPLACE IS STILL SERVED:
# LensBalance.lifetime_earned_ulens is lifetime CREDITED (talyvor-lens #472 measured 27x on a
# five-row fixture, and unbounded across value-neutral stake/unstake round trips). So a mirror that
# silently loses contribution_settled_ulens would send the next screen back to the wrong field.
cannot "EarningsSummary mirrors talyvor-lens earnings.Summary — what a workspace has EARNED, as opposed to what it has been credited" \
    "talyvor-lens internal/earnings/reader.go" \
    "[ \"\$(sed -n '/^type Summary struct/,/^}/p' internal/earnings/reader.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"by_type capital_settled_ulens contribution_settled_ulens contribution_settled_usd_at_peg disabled_gates earning_enabled held_ulens held_usd_at_peg helped_workspaces lens_per_usd reuses revoked_ulens settled_ulens settled_usd_at_peg unclassified_types workspace_id \" ] && [ \"\$(sed -n '/^type Summary struct/,/^}/p' internal/earnings/reader.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Summary struct/,/^}/p' internal/earnings/reader.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?Summary\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/earnings | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the WHOLE json-tag set, so an ADDED field, a REMOVED one and an omitempty that came or went are each a mismatch ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."

cannot "EarningsTypeLine mirrors talyvor-lens earnings.TypeLine — one ledger type's line in the earnings breakdown, including the REASON it was counted that way" \
    "talyvor-lens internal/earnings/reader.go" \
    "[ \"\$(sed -n '/^type TypeLine struct/,/^}/p' internal/earnings/reader.go | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"amount_ulens class kind reason rows type \" ] && [ \"\$(sed -n '/^type TypeLine struct/,/^}/p' internal/earnings/reader.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type TypeLine struct/,/^}/p' internal/earnings/reader.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?TypeLine\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/earnings | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the WHOLE json-tag set, so an ADDED field, a REMOVED one and an omitempty that came or went are each a mismatch ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."


# ── THE THREE TRACK WRITE BODIES, AND WHY THEY ARE NOT ONE ENTRY ─────────────
# DECISION: apps/bff/track.go forwards three request bodies to talyvor-track VERBATIM — the
#           browser authors the keys and no Go struct in this repository names them, so
#           aiRequestBodyRegister.test.ts's `json.Marshal` census CANNOT see them by construction
#           and names them as a boundary. apps/web/src/trackWriteBodyRegister.test.ts derives the
#           population and each route's key set from source and requires the three entries below.
# PREMISE:  talyvor-track binds those six keys, AND the consequence of an upstream rename differs
#           by route.
#
# ⚠ ALL THREE DECODE THROUGH THE SAME HELPER AND THAT IS THE TRAP. `httpx.DecodeJSON` calls
# `dec.DisallowUnknownFields()`, which reads like "a renamed key is a 400 everywhere". It is not:
# encoding/json enforces that flag for STRUCT fields only. MEASURED with the flag toggled as its
# own control (struct+renamed, flag OFF → nil, so the struct result is the flag's doing and not
# the type's):
#
#     struct + {"headline":…}  flag ON  → json: unknown field "headline"   → 400 BAD_JSON
#     map    + {"state":…}     flag ON  → nil, map[state:x]                → the key sails through
#
# and `issue.Store.Update` then drops the unknown key WITHOUT A WORD (`continue`), runs no
# statement at all when nothing survives (`len(setClauses) == 0`), and returns the row unchanged:
# a 200 no caller can tell from a stored edit. Upstream has already paid for this once — the
# comment inside `updatableFields` records `PATCH {"milestone_id": …}` answering 200 with the
# field untouched. FOUR of this app's six keys are on that route.
#
# ⚠ THE TWO model.go COUNTS ARE FILE-WIDE ON PURPOSE, AND AN EXISTING GUARD IS WHY. The first
# draft scoped them with `sed -n '/^type Issue struct/,/^}/p'`, which is precise and which
# mirrorSubsetRegister.test.ts reads as a SECOND mirror entry for the same struct — its rule is
# exactly one `cannot` naming both `internal/model/model.go` and `type Issue struct`, and it went
# red on four assertions. The address is not needed: at 3672af1a `json:"title"` and `json:"body"`
# each occur EXACTLY ONCE in that file, so the count of 1 IS the block-scoped answer. If upstream
# grows a second `title` tag anywhere in model.go this reds — a false red that makes someone look,
# which is the direction to fail in.
#
# ⚠ THE ALLOWLIST COUNT IS BLOCK-SCOPED, AND ITS NEGATIVE CONTROL IS WHY: at 3672af1a
# `"assignee_id":` matches FOUR times in internal/issue/store.go (updatableFields AND
# issueRefQueries among them) and exactly ONCE inside the allowlist. A file-wide count would pass
# on a key that is only ever validated and never writable.
cannot "[POST /api/track/issues] sends {title} and Track binds it on a struct (createBody embeds model.Issue), so an upstream rename is a LOUD 400 BAD_JSON — the browser's createRefusal already surfaces it" \
    "talyvor-track internal/issue/handler.go + internal/model/model.go + internal/httpx/httpx.go" \
    "[ \"\$(grep -c 'var body createBody' internal/issue/handler.go)\" = 1 ] && [ \"\$(grep -c 'json:.title.' internal/model/model.go)\" = 1 ] && [ \"\$(grep -c 'DisallowUnknownFields' internal/httpx/httpx.go)\" = 1 ]   # in a talyvor-track checkout; the STRUCT destination is what makes the flag bite, so all three counts are the claim and any of them at 0 is the failure"

cannot "[PATCH /api/track/issues/{id}] sends {assignee_id,cycle_id,description,priority,project_id,status} and Track decodes into a map[string]any, so DisallowUnknownFields does NOT bite and a renamed or de-allowlisted key is a SILENT 200 with the row unchanged — the one route of the three whose failure this app cannot see" \
    "talyvor-track internal/issue/handler.go + internal/issue/store.go" \
    "[ \"\$(grep -c 'var updates map\[string\]any' internal/issue/handler.go)\" = 1 ] && [ \"\$(awk '/^var updatableFields = map\[string\]struct\{\}\{/,/^\}/' internal/issue/store.go | grep -c -E '^[[:space:]]+\"(status|description|priority|assignee_id|project_id|cycle_id)\":')\" = 6 ]   # in a talyvor-track checkout (cycle_id since B4.1's Cycles screen, project_id since B4.2's issue Project picker); the awk slice is the ALLOWLIST BLOCK alone — assignee_id matches 4x file-wide and a file-wide count would pass on a key that is validated but not writable"

cannot "[POST /api/track/issues/{id}/comments] sends {body} and Track binds it on a struct (model.Comment), so an upstream rename is a LOUD 400 BAD_JSON — author_id is UPSTREAM-BINDS-ONLY, resolved from the verified session member and ignored from the body (SEC-5)" \
    "talyvor-track internal/issue/handler.go + internal/model/model.go" \
    "[ \"\$(grep -c 'var in model.Comment' internal/issue/handler.go)\" = 1 ] && [ \"\$(grep -c 'json:.body.' internal/model/model.go)\" = 1 ] && [ \"\$(grep -c 'in.AuthorID = actorID' internal/issue/handler.go)\" = 1 ]   # in a talyvor-track checkout; the third count is the SEC-5 identity rule this app relies on by NOT sending author_id — if it stopped holding, an omitted key would become a forgeable one"

# ⚠ A PREMISE ABOUT MONEY THAT THIS REPO PRINTS ON SCREEN, WHICH IS WHY IT IS HERE RATHER THAN IN
# A COMMENT. SearchIssues.tsx tells the reader the charge appears in the Lens ledger under
# `track-search`; areas/track/meteredCostCensus.test.tsx asserts the card prints that literal.
# BOTH ends are in THIS repo, so both agree with each other for ever and NEITHER can see the tag
# Track actually sends. A rename upstream leaves this app confidently naming a ledger line that
# no longer exists — the failure is silent, and it is silent on the one Track surface whose spend
# is billed to the workspace rather than to an issue.
#
# ⚠ THE COUNT IS OF THE LIVE CALL LINE, NOT OF THE STRING — AND THE ANCHOR IS THERE BECAUSE THE
# FIRST DRAFT FAILED ITS OWN CONTROL. `"track-search"` appears exactly once in engine.go at
# bfc5574, so an unanchored count looked sufficient; run against a scratch export in which the
# call was renamed and the OLD line left above it as a comment, the unanchored form still
# answered 1. It would have reported a premise it never looked at — the exact failure this
# helper's own header describes. Anchoring to the start of the line drops a commented copy,
# MEASURED: live 1, renamed 0, renamed-with-the-old-line-commented-out 0.
cannot "[GET /api/track/issues/search] SearchIssues.tsx prints \`track-search\` as the ledger tag the workspace's search spend appears under, and the census pins that literal — the tag is set upstream from callEmbeddingsViaLens's featureID argument (X-Talyvor-Feature, engine.go:263) and a rename there makes this app's only workspace-billed cost note name a ledger line that does not exist" \
    "talyvor-track internal/ai/engine.go" \
    "[ \"\$(grep -cE '^[[:space:]]+vec, err := e\\.callEmbeddingsViaLens\\(ctx, workspaceID, \"track-search\", query\\)\$' internal/ai/engine.go)\" = 1 ]   # in a talyvor-track checkout; anchored to the LIVE call line — measured against a scratch export, the unanchored form still answered 1 with the call renamed and the old line left as a comment above it"


# ── THE SIX REQUEST BODIES THIS BFF SENDS talyvor-lens ───────────────────────
#
# The sibling block above asks talyvor-docs and talyvor-track about the bodies this repo builds
# from a NAMED Go struct. These six are anonymous maps and struct literals — json.Marshal(
# map[string]int64{"usd_cents": …}) and friends — which is why aiRequestBodyRegister.test.ts's
# census could only put them in a bucket and count them. An anonymous literal is not a lesser
# claim about another repository; it is the same claim with nowhere to hang a test.
#
# ⚠ NOT ONE OF THE SIX LENS HANDLERS CALLS DisallowUnknownFields. That is the fact the whole
# block rests on and it was MEASURED, not assumed: a renamed key upstream is indistinguishable
# from an absent one, the field takes its ZERO VALUE, and the decode reports success. So the
# question is never "is it an error" — it is "what does the zero value DO", and that was answered
# by executing Lens's own code at f09348d1 in a read-only git archive export (the repo was held
# by another tab and was NEVER written to): the real newProvisionHandler over fakes for its two
# interfaces, and the real downstream validators for the five mounted as closures in main.go.
#
# ⚠⚠ THE MONEY ROUTES FAIL LOUD AND THE CONSENT ROUTES FAIL SILENT. Both amounts are refused by
# an upstream allow-list or minimum, so a renamed usd_cents or lxc_amount_ulxc is a 400 someone
# sees. Every route that records a CHOICE — pooling consent, distill policy, session lifetime —
# answers 200 and stores something else. That is the opposite of where the attention has gone,
# and it is why these six are one block rather than six scattered lines.
#
# The full nine-case verdict table is in apps/web/src/lensRequestBodyRegister.test.ts, which also
# holds each entry below to the key set this repo actually sends. CI here checks out this
# repository alone, so these commands are the only thing that asks Lens.

cannot "[POST /v1/workspaces/{wsID}/billing/checkout] apps/bff/billing.go sends {usd_cents} and Lens binds it on a plain decoder with NO DisallowUnknownFields, so a renamed key is an ACCEPTED zero — LOUD only because 0 is off billing.AllowedTopUpCents() ([1000 5000 10000]) and yields ErrAmountNotAllowed. The refusal is upstream's allow-list, not a decode error, and shortening that list to include 0 would make this route silent" \
    "talyvor-lens cmd/lens/main.go" \
    "[ \"\$(grep -A12 -F 'bill.post(authed, \"/v1/workspaces/{wsID}/billing/checkout\", func' cmd/lens/main.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"usd_cents\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line so a short struct cannot borrow the next handler's tags, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. 30/30 controls red (~/talyvor-queue/w171-lens-register-controls-9f2c.py): key renamed, key added, key deleted, the route mount renamed, and the file emptied, for each of the six"

cannot "[POST /v1/workspaces/{wsID}/lxc/convert] apps/bff/convert.go sends {lxc_amount_ulxc} and a renamed key reaches ConvertLENStoLXC as 0, refused by the 100000 uLXC minimum before the rate engine or the database is touched — LOUD, and again by a downstream minimum rather than by the decoder" \
    "talyvor-lens cmd/lens/main.go" \
    "[ \"\$(grep -A12 -F 'econ.post(authed, \"/v1/workspaces/{wsID}/lxc/convert\", func' cmd/lens/main.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"lxc_amount_ulxc\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line so a short struct cannot borrow the next handler's tags, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. 30/30 controls red (~/talyvor-queue/w171-lens-register-controls-9f2c.py): key renamed, key added, key deleted, the route mount renamed, and the file emptied, for each of the six"

cannot "[POST /v1/workspaces/{wsID}/api-keys] apps/bff/keys.go sends {name,scopes,expires_at} and the two that matter fail in OPPOSITE directions — a renamed scopes is LOUD because tenant.ValidateScopes refuses an empty list AT ISSUANCE, which is load-bearing: auth.RequireScope grandfathers len(Scopes)==0 into passing every scope check, so that refusal is the only thing between this rename and a console-minted key that satisfies the proxy gate spending the workspace credit. A renamed name is SILENT — CreateAPIKey stores an empty name and the blank-name refusal is the BFF's own, so an upstream rename is the ONLY way to reach that arm" \
    "talyvor-lens cmd/lens/main.go" \
    "[ \"\$(grep -A12 -F 'authed.Post(\"/v1/workspaces/{wsID}/api-keys\", func' cmd/lens/main.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"expires_at name scopes\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line so a short struct cannot borrow the next handler's tags, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. 30/30 controls red (~/talyvor-queue/w171-lens-register-controls-9f2c.py): key renamed, key added, key deleted, the route mount renamed, and the file emptied, for each of the six"

cannot "[POST /v1/provision] apps/bff/tenant.go sends {identity,mode,account_id,display_name,cache_poolable,ttl_hours,account_type,money_kind,country,registration_number,signed_in_at} and a renamed ttl_hours is SILENT ON A CREDENTIAL LIFETIME — auth.ClampTTL(0) returns DefaultTokenTTL 24h, so the session JWT this repo asks to keep short at 8h lives three times as long, and the BFF cannot see it because expires_at is computed from the TTL Lens actually applied. A renamed cache_poolable reaches Lens as SILENCE so the new-workspace default replaces the person's choice; identity is the LOUD one, 400. display_name, account_type and money_kind are sign-up's answers (B59.8), sent only by a sign-up; a renamed account_type or money_kind reaches Lens as SILENCE and the workspace is made business and hybrid, whatever the person picked. country and registration_number are sign-up's profile (B59.41), sent only by a sign-up; a renamed one reaches Lens as SILENCE and the workspace keeps no profile. signed_in_at is a re-mint's sign-in time (B50.62, Lens B50.61), sent only by a re-mint; a renamed one reaches Lens as SILENCE and the re-minted token says the person signed in just now, so key recovery's 10-minute rule reads the re-mint" \
    "talyvor-lens cmd/lens/provision_handler.go" \
    "[ \"\$(awk '/^type provisionRequest struct/,/^}/' cmd/lens/provision_handler.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"account_id account_type cache_poolable country display_name identity mode money_kind registration_number signed_in_at ttl_hours\" ] && [ \"\$(sed -n '/^type provisionRequest struct/,/^}/p' cmd/lens/provision_handler.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type provisionRequest struct/,/^}/p' cmd/lens/provision_handler.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?provisionRequest\) (Marshal|Unmarshal)JSON\(' --include='*.go' cmd/lens | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line so a short struct cannot borrow the next handler's tags, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. 30/30 controls red (~/talyvor-queue/w171-lens-register-controls-9f2c.py): key renamed, key added, key deleted, the route mount renamed, and the file emptied, for each of the six ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE, not merely that the tags did not move — see the WIRE-VERSUS-DECLARATION note above this block for what each one refuses and what was measured."

cannot "[PUT /v1/workspaces/{wsID}/distill] apps/bff/distill.go sends {distill_policy} and a rename is SILENT WITH THE FAIL-SAFE AIMED AT THE WRONG SHAPE — normalizeDistillPolicy resolves garbage to DistillDisabled under a comment saying a misconfiguration never silently distills, but a renamed key produces the EMPTY value, which has its own arm: DefaultDistillPolicy, and that is DistillAlways. Measured end to end, a workspace whose owner chose disabled was recorded always, 200" \
    "talyvor-lens cmd/lens/main.go" \
    "[ \"\$(grep -A12 -F 'authed.Put(\"/v1/workspaces/{wsID}/distill\", func' cmd/lens/main.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"distill_policy\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line so a short struct cannot borrow the next handler's tags, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. 30/30 controls red (~/talyvor-queue/w171-lens-register-controls-9f2c.py): key renamed, key added, key deleted, the route mount renamed, and the file emptied, for each of the six"

cannot "[PUT /v1/workspaces/{wsID}/cache-poolable] apps/bff/tenant.go sends {cache_poolable} and Lens binds a plain bool, so a renamed key is false and a workspace that opted IN is recorded opted OUT with a 200 — the privacy-preserving direction, which is exactly why it is written down: a consent that can be withdrawn by an upstream rename with no error anywhere is not being recorded" \
    "talyvor-lens cmd/lens/main.go" \
    "[ \"\$(grep -A12 -F 'authed.Put(\"/v1/workspaces/{wsID}/cache-poolable\", func' cmd/lens/main.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"cache_poolable\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line so a short struct cannot borrow the next handler's tags, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. 30/30 controls red (~/talyvor-queue/w171-lens-register-controls-9f2c.py): key renamed, key added, key deleted, the route mount renamed, and the file emptied, for each of the six"

cannot "[PUT /v1/workspaces/{wsID}/tare] apps/bff/features.go sends {tare_policy} and a rename is SILENT — the missing key decodes as the EMPTY TarePolicy, which normalizeTarePolicy resolves to DefaultTarePolicy, so the switch a customer set on the Features screen is replaced by the default with a 200; the screen re-reads what Lens recorded, so it shows the default rather than the choice, and nothing else says why" \
    "talyvor-lens cmd/lens/main.go" \
    "[ \"\$(grep -A12 -F 'authed.Put(\"/v1/workspaces/{wsID}/tare\", func' cmd/lens/main.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"tare_policy\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line so a short struct cannot borrow the next handler's tags, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. 30/30 controls red (~/talyvor-queue/w171-lens-register-controls-9f2c.py): key renamed, key added, key deleted, the route mount renamed, and the file emptied, for each of the six"

cannot "[PUT /v1/workspaces/{wsID}/cost-optimize-routing] apps/bff/features.go sends {cost_optimize_routing} and Lens binds a plain bool, so a renamed key is false: a workspace that CONSENTED to cost-optimised routing is recorded as not consenting, with a 200 — the quality-preserving direction, written down because a consent an upstream rename can silently withdraw is not being recorded" \
    "talyvor-lens cmd/lens/main.go" \
    "[ \"\$(grep -A12 -F 'authed.Put(\"/v1/workspaces/{wsID}/cost-optimize-routing\", func' cmd/lens/main.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"cost_optimize_routing\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line so a short struct cannot borrow the next handler's tags, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. 30/30 controls red (~/talyvor-queue/w171-lens-register-controls-9f2c.py): key renamed, key added, key deleted, the route mount renamed, and the file emptied, for each of the six"

cannot "[PUT /v1/workspaces/{wsID}/tare-model] apps/bff/features.go sends {enabled} (B27.37) and Lens binds a *bool it requires, so a renamed key is LOUD — a 400, and the Features screen says Not saved — never a silently withdrawn opt-in; written down because the body's key is not the tare_model field the screen reads back" \
    "talyvor-lens cmd/lens/main.go" \
    "[ \"\$(grep -A12 -F 'authed.Put(\"/v1/workspaces/{wsID}/tare-model\", func' cmd/lens/main.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"enabled\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 4d7dfcd before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/tare-training] apps/bff/features.go sends {enabled, by} (B27.38) and Lens binds a *bool it requires beside a by string, so a renamed enabled is LOUD — a 400, and the Features screen says Not saved — never a silently withdrawn opt-in; a renamed by is quiet: the switch is recorded under the caller alone, without the signed-in owner beside it" \
    "talyvor-lens cmd/lens/main.go" \
    "[ \"\$(grep -A12 -F 'authed.Put(\"/v1/workspaces/{wsID}/tare-training\", func' cmd/lens/main.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"by enabled\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 343a8c7 before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/distill-poolable] apps/bff/features.go sends {distill_poolable} and Lens binds a plain bool, so a renamed key is false: a workspace that CONSENTED to sharing its document conversions is recorded as not consenting, with a 200 — the privacy-preserving direction, written down because a consent an upstream rename can silently withdraw is not being recorded" \
    "talyvor-lens cmd/lens/main.go" \
    "[ \"\$(grep -A12 -F 'authed.Put(\"/v1/workspaces/{wsID}/distill-poolable\", func' cmd/lens/main.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"distill_poolable\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line so a short struct cannot borrow the next handler's tags, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main e89a054 before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/logging] apps/bff/features.go sends {logging_policy} and Lens binds a workspace.LoggingPolicy string, so a renamed key is the empty policy: SetLoggingPolicy is handed \"\" instead of the choice the person made on the Features screen" \
    "talyvor-lens cmd/lens/main.go" \
    "[ \"\$(grep -A12 -F 'authed.Put(\"/v1/workspaces/{wsID}/logging\", func' cmd/lens/main.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"logging_policy\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it."

cannot "[POST /v1/workspaces/{wsID}/budgets] apps/bff/features.go sends {scope, period, limit_usd, enforcement} and Lens decodes into budgets.Budget, so a renamed limit_usd is a limit of 0 — which budgets.decide treats as no limit at all: the person set a spending limit, got a 201, and nothing is ever refused" \
    "talyvor-lens cmd/lens/main.go, internal/budgets/budgets.go" \
    "grep -A4 -F 'authed.Post(\"/v1/workspaces/{wsID}/budgets\", func' cmd/lens/main.go | grep -q 'var in budgets.Budget' && [ \"\$(sed -n '/^type Budget struct {/,/^}/p' internal/budgets/budgets.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | LC_ALL=C sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"alert_thresholds created_at ends_at enforcement id limit_usd period scope scope_id spent_usd starts_at updated_at workspace_id\" ] && [ \"\$(sed -n '/^type Budget struct {/,/^}/p' internal/budgets/budgets.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Budget struct {/,/^}/p' internal/budgets/budgets.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?Budget\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/budgets | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the first half fails if the route stops decoding into budgets.Budget, the second compares that struct's whole tag set, and the last two refuse an untagged or embedded field and a custom (Un)MarshalJSON, which would change the wire without moving a tag"

cannot "[PATCH /v1/workspaces/{wsID}/budgets/{id}] apps/bff/features.go sends {period, limit_usd, alert_thresholds, enforcement, ends_at} — every field Store.Update writes, because it replaces them together — and Lens decodes into budgets.Budget, so a renamed key is written as its zero value: a limit of 0 (no limit) or thresholds and end date wiped" \
    "talyvor-lens cmd/lens/main.go, internal/budgets/budgets.go" \
    "grep -A4 -F 'authed.Patch(\"/v1/workspaces/{wsID}/budgets/{id}\", func' cmd/lens/main.go | grep -q 'var in budgets.Budget' && [ \"\$(sed -n '/^type Budget struct {/,/^}/p' internal/budgets/budgets.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | LC_ALL=C sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"alert_thresholds created_at ends_at enforcement id limit_usd period scope scope_id spent_usd starts_at updated_at workspace_id\" ] && [ \"\$(sed -n '/^type Budget struct {/,/^}/p' internal/budgets/budgets.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Budget struct {/,/^}/p' internal/budgets/budgets.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?Budget\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/budgets | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the first half fails if the route stops decoding into budgets.Budget, the second compares that struct's whole tag set, and the last two refuse an untagged or embedded field and a custom (Un)MarshalJSON, which would change the wire without moving a tag"

cannot "[POST /v1/workspaces/{wsID}/billing/subscribe] apps/bff/billing.go sends {plan} and Lens reads an EMPTY plan as the single configured price, so a renamed key is a checkout for a different plan than the one the customer chose — a money path, written down because Stripe would charge that price with a 200 all the way" \
    "talyvor-lens cmd/lens/main.go" \
    "[ \"\$(grep -A12 -F 'subs.post(authed, \"/v1/workspaces/{wsID}/billing/subscribe\", func' cmd/lens/main.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"plan\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line so a short struct cannot borrow the next handler's tags, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 412658b before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/provider-keys/{provider}] apps/bff/provider_keys.go sends {key} when a BYOK subscriber adds or replaces a provider key on Settings (B27.27), and Lens refuses an empty key with a 400, so a renamed key is a key that is never stored and every request goes on Talyvor's key and is charged — a money path the screen would only show as a refusal" \
    "talyvor-lens cmd/lens/provider_keys_routes.go" \
    "[ \"\$(grep -A8 -F 'func newProviderKeyPutHandler(s *byok.Store) http.HandlerFunc {' cmd/lens/provider_keys_routes.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"key\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main a9b1907 before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/approval-chat] apps/bff/approval_chat.go sends {kind, url, approvals, receipts} when the owner or an admin saves a Slack, Teams or Discord webhook on Settings (B68.66), and Lens refuses an empty kind or address with a 400 and a webhook sent nothing with a 400, so a renamed kind or url is a refusal the screen shows, but a renamed approvals or receipts is a 200 that sends the chat something other than what was chosen" \
    "talyvor-lens cmd/lens/approval_chat_routes.go" \
    "[ \"\$( { grep -A12 -F 'func newApprovalChatPutHandler(s *approvalchat.Store) http.HandlerFunc {' cmd/lens/approval_chat_routes.go | sed '/NewDecoder/q'; sed -n '/^type Sends struct/,/^}/p' internal/approvalchat/approvalchat.go; } | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"approvals kind receipts url\" ] && [ \"\$(sed -n '/^type Sends struct/,/^}/p' internal/approvalchat/approvalchat.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Sends struct/,/^}/p' internal/approvalchat/approvalchat.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?Sends\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/approvalchat | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the handler's own keys up to its decoder, and the embedded approvalchat.Sends's two, AND the two clauses after it say Sends's declaration is still the wire. Run against lens PR #1321's head 6674fb9f before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/billing/subscription/plan] apps/bff/billing.go sends {plan} when a subscriber switches plan on /plans (B18.20), and Lens refuses an empty or unknown plan with a 400, so a renamed key is a switch that never happens — a money path, since the switch is what Stripe prorates" \
    "talyvor-lens cmd/lens/main.go" \
    "[ \"\$(grep -A12 -F 'subs.post(authed, \"/v1/workspaces/{wsID}/billing/subscription/plan\", func' cmd/lens/main.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"plan\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 8e815f7 before this merge: it settles."

cannot "[DELETE /v1/workspaces/{wsID}/stored-answers] apps/bff/stored_answers.go sends {scope, confirm} from Features' Stored answers (B21.4), and Lens refuses an unknown scope and a confirm that is not the workspace's name, so a renamed key is a 400 the person sees and nothing is deleted — loud, but the only delete a customer can run on their own data" \
    "talyvor-lens internal/storedanswers/http.go" \
    "[ \"\$(grep -A12 -F 'func DeleteHandler(store Deleter, wsm WorkspaceLookup) http.HandlerFunc {' internal/storedanswers/http.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"confirm scope\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 1812c09 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/deletion-requests] apps/bff/stored_answers.go sends {note} when Features asks Talyvor to delete everything (B21.4); Lens reads a renamed key as an empty note and still records the request, so only the note's words are lost" \
    "talyvor-lens internal/storedanswers/http.go" \
    "[ \"\$(grep -A12 -F 'func FileRequestHandler(store Deleter) http.HandlerFunc {' internal/storedanswers/http.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"note\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 1812c09 before this merge: it settles."

cannot "[POST /v1/feedback] apps/bff/feedback.go sends {request_id, signal} when the chat marks an answer wrong (B23.12). Lens refuses a body with neither request_id nor prompt_hash with a 400, so a rename is loud — but it is a thumbs-down that fails on every answer, and a wrong answer that goes on being served to everyone" \
    "talyvor-lens internal/proxy/answer_feedback.go" \
    "[ \"\$(grep -A12 -F 'func AnswerFeedbackHandler(' internal/proxy/answer_feedback.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"prompt_hash request_id signal\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set, which fails. Run against lens main 9345ad3 before this merge: it settles."

cannot "[POST /v1/prompts] apps/bff/chat_prompts.go sends {name, content, description} when Chat's prompt library saves a prompt (B28.370). Lens refuses an empty name or content with a 400, so a rename of either is loud; a renamed description is stored empty, so only its words are lost" \
    "talyvor-lens internal/prompts/manager.go" \
    "[ \"\$(grep -A12 -F 'type Prompt struct {' internal/prompts/manager.go | sed '/^}/q' | grep -oE 'json:\"[a-z0-9_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"content created_at created_by description id is_active name updated_at version workspace_id\" ] && [ \"\$(sed -n '/^type Prompt struct/,/^}/p' internal/prompts/manager.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Prompt struct/,/^}/p' internal/prompts/manager.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?Prompt\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/prompts | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main b69dfa5 before this merge: it settles."

cannot "[POST /v1/waitlist] apps/bff/waitlist.go sends {email, page, utm_source, utm_medium, utm_campaign, ref} when a visitor joins talyvor.com's waitlist (B44.1; ref, the referrer's code, B45.21). Lens refuses a missing email with a 400, so a renamed email is loud; a renamed page or utm key is stored empty, so only where the signup came from is lost" \
    "talyvor-lens cmd/lens/waitlist_handler.go" \
    "[ \"\$(grep -A12 -F 'type waitlistRequest struct {' cmd/lens/waitlist_handler.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"email page ref utm_campaign utm_medium utm_source\" ] && [ \"\$(sed -n '/^type waitlistRequest struct/,/^}/p' cmd/lens/waitlist_handler.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type waitlistRequest struct/,/^}/p' cmd/lens/waitlist_handler.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?waitlistRequest\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' cmd/lens | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, and a missing anchor yields the EMPTY set, which fails; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main da989ab before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents] apps/bff/agent_bank.go sends {name, colour, fiat_currency} when the Agent Bank creates an agent (B19.4) with the helper its owner picked (B57.124), its own account in the account's currency (B61.87); Lens refuses an empty name, so a renamed name is a 400 the person sees and no agent is created — loud; a renamed colour is silent: Lens picks the agent a colour, so it wears a different helper; a renamed fiat_currency is silent too: Lens opens the agent's account in euros, and its rules page offers them in that currency. It does not send face, owner_user_id, template or wallet_kind: Lens picks the face, the workspace decides the wallet, the owner is the session and the rules template is saved after" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A20 -F 'r.Post(\"/v1/workspaces/{wsID}/agents\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"colour face fiat_currency name owner_user_id picture role role_word template wallet_kind\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 6f14a56 before this merge (B61.102): it settles."

cannot "[PUT /v1/workspaces/{wsID}/name] apps/bff/workspace_name.go sends {name} when sign-up names the workspace on Home's first-agent card (B46.16); Lens refuses an empty name, so a renamed key is a 400 the person sees and the name is not saved — loud" \
    "talyvor-lens cmd/lens/workspace_name_handler.go" \
    "[ \"\$(grep -A20 -F 'r.Put(\"/v1/workspaces/{wsID}/name\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/workspace_name_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"name\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 285f6ff before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/member-invites] apps/bff/workspace_members.go sends {max_uses, expires_at} when Settings, Members makes an invite link (B52.36); Lens refuses a max_uses under 1 and an expires_at not in the future, so a renamed key is a 400 the person sees and no link is made — loud" \
    "talyvor-lens cmd/lens/workspace_members_handler.go" \
    "[ \"\$(grep -A20 -F 'r.Post(\"/v1/workspaces/{wsID}/member-invites\", keyOwnerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/workspace_members_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"expires_at max_uses\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 8464f3c before this merge (B52.36): it settles."

cannot "[PUT /v1/workspaces/{wsID}/roles] apps/bff/workspace_roles.go sends {email, role} when Settings, Team and roles gives an email a role (B28.70); Lens refuses an email that is not one address and a role that is not viewer, finance, approver or admin, so a renamed key is a 400 the owner sees and no role is given — loud" \
    "talyvor-lens cmd/lens/workspace_roles_handler.go" \
    "[ \"\$(grep -A20 -F 'r.Put(\"/v1/workspaces/{wsID}/roles\", keyOwnerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/workspace_roles_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"email role\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main c1bb16b before this merge (B28.70): it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/keys] apps/bff/agent_bank.go sends {name} when the Agent Bank issues an agent a key (B19.4); Lens reads a renamed key as no name and names the key after the agent id, so only the label is lost" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A20 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/keys\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"name\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main da5bbfc before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/fund and /withdraw] apps/bff/agent_bank.go sends {amount_ulxc} when the Agent Bank moves LXC between the workspace and an agent (B19.4); both routes share one decoder, and Lens refuses an amount that is not positive, so a renamed key is a 400 and nothing moves — loud" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A20 -F 'move := func(fn func(ctx context.Context, workspaceID, agentID string, amount int64) (int64, error)) http.HandlerFunc {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_ulxc\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main da5bbfc before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/messages] apps/bff/agent_threads.go sends {body, attachments, links} when the owner writes to an agent in Talyvor Chat (B68.6, Lens B68.2; attachments and links B69.27, Lens B69.5); Lens refuses an empty message after cleaning it, so a renamed body is a 400 and nothing is kept — loud; a renamed attachments or links keeps the words without what was added — silent" \
    "talyvor-lens cmd/lens/agent_thread_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/messages\", threadOwnerSide(bank, func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_thread_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"attachments body links\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 397dc94 before this merge (B69.27): it settles."

cannot "[PATCH /v1/workspaces/{wsID}/plans/{planID}/items/{itemID}] apps/bff/agent_plans.go sends {state} when the owner chooses, shortlists or un-chooses an option of a plan in an agent's chat (B69.27, Lens B69.3); Lens decodes it with DisallowUnknownFields, so a renamed key is a 400 and the plan stays as it was — loud" \
    "talyvor-lens cmd/lens/agent_plans_handler.go" \
    "[ \"\$(grep -A3 -F 'r.Patch(\"/v1/workspaces/{wsID}/plans/{planID}/items/{itemID}\", planOwnerSide(bank, func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_plans_handler.go | sed '/decode(/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"state\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decode line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 397dc94 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/questions/{questionID}/answer] apps/bff/agent_threads.go sends {answer} when the owner answers one of the agent's questions in its chat (B69.45, Lens B69.44); Lens refuses a body with no answer, so a renamed key is a 400 and the question stays open — loud" \
    "talyvor-lens cmd/lens/agent_thread_handler.go" \
    "[ \"\$(grep -A4 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/questions/{questionID}/answer\", threadOwnerSide(bank, func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_thread_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"answer\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 65e5454e before this merge (B69.45): it settles."

cannot "[POST /v1/workspaces/{wsID}/plans/{planID}/shares] apps/bff/plan_shares.go sends {prices, who} when the owner switches a plan's link on or changes what its page shows (B69.29, Lens B69.4: economy.PlanShareFields, decoded by cmd/lens/plan_shares_handler.go); Lens decodes it with DisallowUnknownFields, so a renamed key is a 400 and the link stays as it was — loud" \
    "talyvor-lens internal/economy/plan_shares.go" \
    "[ \"\$(sed -n '/^type PlanShareFields struct/,/^}/p' internal/economy/plan_shares.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\n' ' ' | sed 's/ \$//')\" = \"prices who\" ] && [ \"\$(sed -n '/^type PlanShareFields struct/,/^}/p' internal/economy/plan_shares.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type PlanShareFields struct/,/^}/p' internal/economy/plan_shares.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?PlanShareFields\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the WHOLE json-tag set of economy.PlanShareFields, the body the share route decodes, and TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE: every field line is tagged, and the type has no custom (Un)MarshalJSON in its package. Run against lens main 57e3cdb5 before this merge (B69.29): it settles."

cannot "[POST /signin/requests/{requestID}/wait] apps/bff/signin_sites.go sends {wait} when the Sign in with Talyvor page asks whether the person answered on their phone (B68.89, Lens B68.58); Lens refuses a body with no wait, so a renamed key is a 400 and the page never goes back to the site — loud" \
    "talyvor-lens cmd/lens/sign_in_handler.go" \
    "[ \"\$(grep -A4 -F 'r.Post(\"/signin/requests/{requestID}/wait\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/sign_in_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"wait\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 50061c4 before this merge (B68.89): it settles."

cannot "[POST /v1/workspaces/{wsID}/signin-sites] apps/bff/signin_sites.go sends {name, logo_url, redirect_uris} when a business's owner registers a site for Sign in with Talyvor (B68.89, Lens B68.58: economy.SignInSiteRequest, decoded by cmd/lens/sign_in_handler.go); a renamed name or redirect_uris is a 400 (a site needs both) — loud; a renamed logo_url registers the site with no logo — quiet" \
    "talyvor-lens internal/economy/sign_in.go" \
    "[ \"\$(sed -n '/^type SignInSiteRequest struct/,/^}/p' internal/economy/sign_in.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\n' ' ' | sed 's/ \$//')\" = \"logo_url name redirect_uris\" ] && [ \"\$(sed -n '/^type SignInSiteRequest struct/,/^}/p' internal/economy/sign_in.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type SignInSiteRequest struct/,/^}/p' internal/economy/sign_in.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?SignInSiteRequest\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the WHOLE json-tag set of economy.SignInSiteRequest, the body the route decodes, and TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE: every field line is tagged, and the type has no custom (Un)MarshalJSON in its package. Run against lens main 50061c4 before this merge (B68.89): it settles."

cannot "[POST /v1/workspaces/{wsID}/travellers] apps/bff/travel_details.go sends {given_names, surname, date_of_birth, nationality, passport_number, passport_expiry} when the owner adds a traveller in Settings (B69.33, Lens B69.7: economy.TravellerInput is partners.TravellerDetails, decoded by cmd/lens/travellers_handler.go); Lens decodes it with DisallowUnknownFields, so a renamed key is a 400 and nothing is kept — loud; loyalty is bound upstream and not sent" \
    "talyvor-lens internal/partners/servicebook.go" \
    "[ \"\$(sed -n '/^type TravellerDetails struct/,/^}/p' internal/partners/servicebook.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\n' ' ' | sed 's/ \$//')\" = \"date_of_birth given_names loyalty nationality passport_expiry passport_number surname\" ] && [ \"\$(sed -n '/^type TravellerDetails struct/,/^}/p' internal/partners/servicebook.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type TravellerDetails struct/,/^}/p' internal/partners/servicebook.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?TravellerDetails\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/partners | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the WHOLE json-tag set of partners.TravellerDetails, the body the travellers route decodes, and TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE: every field line is tagged, and the type has no custom (Un)MarshalJSON in its package. Run against lens main b2ef125 before this merge (B69.33): it settles."

cannot "[POST /v1/workspaces/{wsID}/travellers/{travellerID}/show] apps/bff/travel_details.go sends {assertion} when the owner presses Show with your passkey on a traveller in Settings (B69.50, Lens B69.48), the assertion a passkey's signature over that traveller's show challenge; Lens decodes it with DisallowUnknownFields, so a renamed key is a 400 and nothing is shown — loud" \
    "talyvor-lens cmd/lens/travellers_handler.go" \
    "[ \"\$(grep -A5 -F 'r.Post(\"/v1/workspaces/{wsID}/travellers/{travellerID}/show\", travellerOwnerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/travellers_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 12110de8 before this merge (B69.50): it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/services/{serviceID}/challenge] apps/bff/agent_services.go sends {abilities, limit_minor, currency} when the owner asks whether connecting a service to an agent widens what it holds there, and for the challenge it is signed over (B69.28, Lens B69.1); Lens decodes it with DisallowUnknownFields, so a renamed key is a 400 and nothing is signed — loud" \
    "talyvor-lens internal/economy/agent_services.go" \
    "[ \"\$(sed -n '/^type ServiceGrant struct/,/^}/p' internal/economy/agent_services.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\n' ' ' | sed 's/ \$//')\" = \"abilities currency limit_minor\" ] && [ \"\$(sed -n '/^type ServiceGrant struct/,/^}/p' internal/economy/agent_services.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type ServiceGrant struct/,/^}/p' internal/economy/agent_services.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?ServiceGrant\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the WHOLE json-tag set of economy.ServiceGrant, the body the challenge decodes (cmd/lens/agent_services_handler.go readGrant embeds it), and TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE: every field line is tagged, and the type has no custom (Un)MarshalJSON in its package. Run against lens main 540febba before this merge (B69.28): it settles."

cannot "[PUT /v1/workspaces/{wsID}/agents/{agentID}/services/{serviceID}] apps/bff/agent_services.go sends {abilities, limit_minor, currency, assertion} when the owner connects, widens or narrows an agent's service (B69.28, Lens B69.1: economy.ServiceGrant embedded beside the passkey's assertion); Lens decodes it with DisallowUnknownFields, so a renamed grant key is a 400 and the connection stays as it was — loud; a renamed assertion is a widening refused 403 unsigned — loud" \
    "talyvor-lens cmd/lens/agent_services_handler.go" \
    "[ \"\$({ grep -A4 -F 'readGrant := func(w http.ResponseWriter, req *http.Request) (economy.ServiceGrant, *passkey.Assertion, bool) {' cmd/lens/agent_services_handler.go | sed '/NewDecoder/q'; grep -A4 -F 'ServiceGrant struct {' internal/economy/agent_services.go | sed '/^}/q'; } | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"abilities assertion currency limit_minor\" ]   # in a talyvor-lens checkout: the handler's own assertion and the economy.ServiceGrant it embeds (internal/economy/agent_services.go); each window is BOUNDED (the decoder line, the struct's closing brace), and a missing anchor drops its keys — which fails this comparison rather than passing it. Run against lens main 540febba before this merge (B69.28): it settles."

cannot "[PUT /v1/workspaces/{wsID}/agents/{agentID}/rules] apps/bff/agent_bank.go sends economy.AgentRules when the Agent Bank saves an agent's rules (B19.4), with the marketplace listings it may use (B19.19), its hourly and weekly caps (B28.24, null keeps what Lens holds), its per-model daily caps (B28.25, null keeps what Lens holds), its requests a minute (B28.26, null keeps what Lens holds), who it may and may not pay (B28.27, null keeps what Lens holds), what it may pay one payee a day (B28.28, null keeps what Lens holds) or a month (B41.4, null keeps what Lens holds), its pause-on-unusual-spend switch carried back as read (B19.6) and its \"Can use Instant transfer\" switch (B59.19, null keeps what Lens holds); Lens decodes it with DisallowUnknownFields, so a renamed rule is a 400 and the old rules stay — loud" \
    "talyvor-lens internal/economy/agent_rules.go" \
    "[ \"\$(sed -n '/^type AgentRules struct {/,/^}/p' internal/economy/agent_rules.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"active_from active_until allowed_currencies allowed_licences allowed_listings allowed_merchant_categories allowed_models allowed_payees allowed_providers approval_above_minor approval_above_ulxc blocked_merchant_categories blocked_payees currency daily_limit_minor daily_limit_ulxc fx_daily_limit_minor fx_daily_limit_ulxc hourly_limit_minor hourly_limit_ulxc max_commitment_ulxc max_per_payment_minor max_per_request_ulxc may_instant_transfer may_subscribe model_daily_limits_ulxc monthly_limit_minor monthly_limit_ulxc pause_on_unusual_spend payee_allowances payee_countries payee_currencies payee_daily_limits_minor payee_daily_limits_ulxc payee_monthly_limits_minor payee_monthly_limits_ulxc quiet_from quiet_until requests_per_minute timezone weekly_limit_minor weekly_limit_ulxc\" ] && [ \"\$(sed -n '/^type AgentRules struct/,/^}/p' internal/economy/agent_rules.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type AgentRules struct/,/^}/p' internal/economy/agent_rules.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?AgentRules\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). B41.4 adds payee_monthly_limits_ulxc, and declares allowed_licences, max_commitment_ulxc, may_subscribe and payee_allowances bound upstream and not sent. B61.87 adds currency and the six limits in its minor units (Lens B61.12), and declares allowed_currencies and fx_daily_limit_ulxc bound upstream and not sent. Run against lens main 48a0e2c7 before this merge: it settles. B61.64 adds allowed_merchant_categories and blocked_merchant_categories (Lens B61.43, lens 6c3f9299). B61.156 adds fx_daily_limit_minor, payee_daily_limits_minor and payee_monthly_limits_minor (Lens B61.40), and declares all three bound upstream and not sent: the app sends none of them, and names each payee cap in payee_daily_limits_ulxc and payee_monthly_limits_ulxc alone, which Lens moves at the peg on dollar rules and refuses, loud, when one changes on rules in pounds or euros. B41.10 adds payee_countries and payee_currencies (Lens B41.110) and sends both: null keeps what Lens holds, {} clears. Run against lens main e3d95fd5 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/card] apps/bff/agent_bank.go sends agentcard.Cardholder {first_name, last_name, email, phone_number, line1, line2, city, postal_code, country} when Agent Wallets issues an agent its test-mode card (B19.24, the phone B27.21); Lens refuses a cardholder without first_name, last_name, line1, city or postal_code, so a renamed one of those is a 400 and no card is issued — loud; a renamed email, phone_number, line2 or country is silent: the card is issued with no email, the test-mode phone, no second line, or in GB" \
    "talyvor-lens internal/agentcard/agentcard.go" \
    "[ \"\$(grep -A12 -F 'type Cardholder struct {' internal/agentcard/agentcard.go | sed '/^}/q' | grep -oE 'json:\"[a-z0-9_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"city country email first_name last_name line1 line2 phone_number postal_code\" ] && [ \"\$(sed -n '/^type Cardholder struct/,/^}/p' internal/agentcard/agentcard.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Cardholder struct/,/^}/p' internal/agentcard/agentcard.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?Cardholder\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/agentcard | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 0b24da0 before the B27.21 merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/pay] apps/bff/agent_bank.go sends {to_agent_id, amount_ulxc, memo} when the Agent Bank pays one agent from another (B19.4), and apps/bff/mcp_agents.go sends {to_agent_id, amount_minor, currency, memo} when an assistant pays from an agent's account in its currency (B61.19, Lens B61.18); Lens refuses an empty payee, an amount that is not positive or an amount_minor without its currency, so those renames are loud, but a renamed memo is dropped silently and changes which approval a payment matches. Neither sends funding: Lens pays test money unless it is named" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A40 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/pay\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_minor amount_ulxc currency funding memo to_agent_id\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main c18afd4 before this merge (B61.19, the window widened to the decoder B61.18 moved): it settles."

cannot "[PUT /v1/workspaces/{wsID}/agents/{agentID}/handle] apps/bff/wallet_money.go sends {handle} when Agent Wallets sets an agent's address (B22.10); Lens refuses a handle that is malformed, so a renamed key is a 400 and the handle stays — loud" \
    "talyvor-lens cmd/lens/agent_transfers_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Put(\"/v1/workspaces/{wsID}/agents/{agentID}/handle\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_transfers_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"handle\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main b84c157 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/send] apps/bff/wallet_money.go sends {to, amount_ulxc, memo} when Agent Wallets sends credits to any agent (B22.10); Lens decodes it into the move struct it shares with its sibling route, and refuses an empty address or an amount that is not positive, so those renames are loud, but a renamed memo is dropped silently" \
    "talyvor-lens cmd/lens/agent_transfers_handler.go" \
    "[ \"\$(grep -A6 -F 'type move struct {' cmd/lens/agent_transfers_handler.go | sed '/}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_ulxc from memo to\" ] && [ \"\$(grep -A8 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/send\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_transfers_handler.go | sed '/NewDecoder/q' | grep -c 'var in move')\" = 1 ] && [ \"\$(sed -n '/type move struct {/,/^[[:space:]]}/p' cmd/lens/agent_transfers_handler.go | sed '1d' | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/type move struct {/,/^[[:space:]]}/p' cmd/lens/agent_transfers_handler.go | sed '1d' | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?move\) (Marshal|Unmarshal)JSON\(' --include='*.go' cmd/lens | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; both windows are BOUNDED (the struct at its closing brace, the route at its decoder line), and a missing anchor yields the EMPTY set or a zero count — which fails this comparison rather than passing it; and two clauses say move's declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main b84c157 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/requests] apps/bff/wallet_money.go sends {from, amount_ulxc, memo} when Agent Wallets asks any agent for credits (B22.10); Lens decodes it into the move struct it shares with its sibling route, and refuses an empty address or an amount that is not positive, so those renames are loud, but a renamed memo is dropped silently" \
    "talyvor-lens cmd/lens/agent_transfers_handler.go" \
    "[ \"\$(grep -A6 -F 'type move struct {' cmd/lens/agent_transfers_handler.go | sed '/}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_ulxc from memo to\" ] && [ \"\$(grep -A8 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/requests\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_transfers_handler.go | sed '/NewDecoder/q' | grep -c 'var in move')\" = 1 ] && [ \"\$(sed -n '/type move struct {/,/^[[:space:]]}/p' cmd/lens/agent_transfers_handler.go | sed '1d' | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/type move struct {/,/^[[:space:]]}/p' cmd/lens/agent_transfers_handler.go | sed '1d' | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?move\) (Marshal|Unmarshal)JSON\(' --include='*.go' cmd/lens | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; both windows are BOUNDED (the struct at its closing brace, the route at its decoder line), and a missing anchor yields the EMPTY set or a zero count — which fails this comparison rather than passing it; and two clauses say move's declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main b84c157 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/loans] apps/bff/wallet_money.go sends {to, principal_ulxc, interest_bps, instalments, every, late_fee_ulxc, memo} when Agent Wallets offers a loan to another company's agent (B22.10); Lens refuses an empty address, a principal that is not positive, instalments outside 1 to 120 or an unknown every, so those renames are loud, but a renamed interest_bps or late_fee_ulxc is silent: the loan is offered at no interest, or with no late fee, and a renamed memo is dropped" \
    "talyvor-lens cmd/lens/company_loans_handler.go" \
    "[ \"\$(grep -A30 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/loans\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/company_loans_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"every instalments interest_bps late_fee_ulxc memo principal_ulxc to\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main fdacc79 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/escrows] apps/bff/wallet_holdings.go sends {to, amount_ulxc, release_at, memo} when Agent Wallets pays into escrow for any agent (B22.12); Lens refuses an empty address, a zero release_at or an amount that is not positive, so those renames are loud, but a renamed memo is dropped silently" \
    "talyvor-lens cmd/lens/agent_escrows_handler.go" \
    "[ \"\$(grep -A14 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/escrows\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_escrows_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_ulxc memo release_at to\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main d68b432 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/escrows/{escrowID}/dispute] apps/bff/wallet_holdings.go sends {reason} when Agent Wallets disputes an escrow (B22.12); Lens refuses a dispute with no reason, so a rename is loud" \
    "talyvor-lens cmd/lens/agent_escrows_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/escrows/{escrowID}/dispute\", payerAct(func(req *http.Request, wsID, escrowID string) (economy.Escrow, error) {' cmd/lens/agent_escrows_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"reason\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main d68b432 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/pots] apps/bff/wallet_holdings.go sends {name, kind, target_ulxc, locked_until} when Agent Wallets creates a pot (B22.12); Lens refuses an empty name or an unknown kind, so those renames are loud, but a renamed target_ulxc or locked_until is silent: the pot has no target, or is not locked" \
    "talyvor-lens cmd/lens/agent_pots_handler.go" \
    "[ \"\$(grep -A10 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/pots\", agentOrOwner(func(w http.ResponseWriter, req *http.Request, ws, agentID string) {' cmd/lens/agent_pots_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"kind locked_until name target_ulxc\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main d68b432 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/pots/{potID}/in] apps/bff/wallet_holdings.go sends {amount_ulxc} when Agent Wallets moves credits into or out of a pot (B22.12); Lens refuses an amount that is not positive, so a rename is loud" \
    "talyvor-lens cmd/lens/agent_pots_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/pots/{potID}/\"+dir, agentOrOwner(func(w http.ResponseWriter, req *http.Request, ws, agentID string) {' cmd/lens/agent_pots_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_ulxc\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main d68b432 before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/agents/{agentID}/pots/{potID}/lock] apps/bff/wallet_holdings.go sends {locked_until} when Agent Wallets locks a pot until a date (B22.12); a renamed locked_until is SILENT: Lens reads null, which unlocks a pot whose lock is not in force instead of locking it" \
    "talyvor-lens cmd/lens/agent_pots_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Put(\"/v1/workspaces/{wsID}/agents/{agentID}/pots/{potID}/lock\", agentOrOwner(func(w http.ResponseWriter, req *http.Request, ws, agentID string) {' cmd/lens/agent_pots_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"locked_until\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main d68b432 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/portfolios] apps/bff/wallet_holdings.go sends {name, cash_uusd} when Agent Wallets opens a simulated portfolio (B22.12); Lens refuses an empty name or cash that is not positive, so those renames are loud" \
    "talyvor-lens cmd/lens/sim_trading_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/portfolios\", agentOrOwner(func(w http.ResponseWriter, req *http.Request, ws, agentID string) {' cmd/lens/sim_trading_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"cash_uusd name\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main d68b432 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/cash-outs] apps/bff/wallet_holdings.go sends {amount_ulxc, destination, assertion} when Agent Wallets asks to cash an agent's credits out (B22.12), signed with a passkey or the phone's key since B28.67; Lens refuses an amount that is not positive, an empty destination, or a missing signature once the workspace has a key (B28.339), so those renames are loud" \
    "talyvor-lens cmd/lens/agent_cash_outs_handler.go" \
    "[ \"\$(sed -n '/type cashOutBody struct {/,/^[[:space:]]*}/p' cmd/lens/agent_cash_outs_handler.go | sed 1d | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ')\" = \"amount_ulxc assertion destination \" ] && [ \"\$(sed -n '/type cashOutBody struct {/,/^[[:space:]]*}/p' cmd/lens/agent_cash_outs_handler.go | sed 1d | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/type cashOutBody struct {/,/^[[:space:]]*}/p' cmd/lens/agent_cash_outs_handler.go | sed 1d | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?cashOutBody\) (Marshal|Unmarshal)JSON\(' --include='*.go' cmd/lens | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; B28.339 moved the body out of the route into this struct, which the challenge route shares. The WHOLE tag set, the window BOUNDED at the struct's closing brace (its opening line dropped), every field line tagged, and no marshaller for it; a missing anchor yields the EMPTY set, which fails the comparison rather than passing it. Run against lens main f08e5d0 before this merge: it settles."

cannot "[PATCH /v1/workspaces/{wsID}/agents/{agentID}] apps/bff/agent_bank.go sends {name, description, colour} when Agent Wallets renames or describes an agent (B28.21) or picks its helper (B57.124); Lens decodes it with DisallowUnknownFields and refuses a body with none of them, so those renames are loud. It does not send face: Lens keeps the face it picked. B28.35: it sends {ends_at, assertion} when the agent's owner gives it an end date, moves it or clears it (Lens B28.311); a later date or none with no readable assertion is a 403 and the date is kept" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A14 -F 'r.Patch(\"/v1/workspaces/{wsID}/agents/{agentID}\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion colour description ends_at face name picture role role_word\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 22545e8d before this merge (B28.35): it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/end-date/challenge] apps/bff/agent_bank.go sends {ends_at} when an agent's owner moves its end date later or clears it (B28.35, for Lens B28.311); the challenge names exactly that date, so a renamed field gives a challenge for no date and the PATCH it signs is refused with 403, which is loud" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/end-date/challenge\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"ends_at\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 22545e8d before this merge (B28.35): it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/rules/simulate] apps/bff/agent_bank.go sends economy.SimulatedRequest {amount_ulxc, model, provider, payee: {kind, id}, at, always_allow: {amount_ulxc, per}} when Agent Wallets asks whether an agent's rules would let a request through (B28.30), and an approval card previews always allowing its payee (B41.4); Lens decodes it with DisallowUnknownFields, so a renamed field is a 400 and the screen says it could not ask — loud" \
    "talyvor-lens internal/economy/agent_rule_simulator.go" \
    "[ \"\$(grep -A20 -F 'type SimulatedRequest struct {' internal/economy/agent_rule_simulator.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"always_allow amount_minor amount_ulxc at currency licence model payee provider\" ] && [ \"\$(sed -n '/^type PayeeAllowance struct/,/^}/p' internal/economy/agent_rules.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_ulxc per\" ] && [ \"\$(sed -n '/^type PayeeAllowance struct/,/^}/p' internal/economy/agent_rules.go | sed '1d' | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type PayeeAllowance struct/,/^}/p' internal/economy/agent_rules.go | sed '1d' | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?PayeeAllowance\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ] && [ \"\$(grep -A5 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/rules/simulate\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | grep -c 'dec.DisallowUnknownFields()')\" = 1 ] && [ \"\$(sed -n '/^type SimulatedRequest struct {/,/^}/p' internal/economy/agent_rule_simulator.go | sed '1d' | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type SimulatedRequest struct {/,/^}/p' internal/economy/agent_rule_simulator.go | sed '1d' | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?SimulatedRequest\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, and a missing anchor yields the EMPTY set or a zero count — which fails this comparison rather than passing it; and two clauses say SimulatedRequest's declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON); B41.4 adds always_allow, PayeeAllowance {amount_ulxc, per}, and declares licence bound upstream and not sent; B61.87 adds amount_minor and currency (Lens B61.12), with the window widened to reach them. Run against lens main 48a0e2c7 before this merge: it settles."

cannot "[POST /mcp] apps/bff/chat_tools.go sends a JSON-RPC request {jsonrpc, id, method, params} — params {name, arguments} for tools/call — when Chat lists or calls Lens's read-only wallet tools to answer what the agents spent (B28.349); a renamed method or params is Lens's 'method not found' or 'Invalid params', so Chat offers no tools and asks without them — loud on the tools, quiet on the answer" \
    "talyvor-lens internal/mcp/server.go" \
    "[ \"\$(grep -A6 -F 'type rpcRequest struct {' internal/mcp/server.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"id jsonrpc method params\" ] && [ \"\$(grep -A4 -F 'type toolCallParams struct {' internal/mcp/server.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"arguments name\" ] && [ \"\$(sed -n '/^type rpcRequest struct {/,/^}/p' internal/mcp/server.go | sed '1d' | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type rpcRequest struct {/,/^}/p' internal/mcp/server.go | sed '1d' | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?rpcRequest\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/mcp | wc -l | tr -d ' ')\" = 0 ] && [ \"\$(sed -n '/^type toolCallParams struct {/,/^}/p' internal/mcp/server.go | sed '1d' | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type toolCallParams struct {/,/^}/p' internal/mcp/server.go | sed '1d' | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?toolCallParams\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/mcp | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; both windows are BOUNDED at the struct's closing brace, and a missing anchor yields the EMPTY set or a zero count — which fails this comparison rather than passing it; and four clauses say rpcRequest's and toolCallParams' declarations are still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main edf60cb before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/rules/rollback] apps/bff/agent_bank.go sends {version, assertion} when Agent Wallets rolls an agent's rules back to an earlier version (B28.31), the assertion a passkey's signature when the rollback loosens the rules (B55.14, for Lens B55.13); Lens refuses a body whose version is missing or not positive with 400, and a looser rollback without a readable assertion with 403, so a renamed field is loud" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/rules/rollback\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion version\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. B55.14 adds assertion. Run against lens main 61199867 before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/agents/{agentID}/rules] apps/bff/agent_bank.go sends {rules, assertion} when a save loosens an agent's rules and a passkey has signed it (B55.14, for Lens B55.13); Lens reads a body that is not exactly that wrapper as bare rules and refuses an unknown rule with 400, and a looser save with no readable assertion with 403, so a renamed field is loud" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A12 -F 'r.Put(\"/v1/workspaces/{wsID}/agents/{agentID}/rules\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/wrapped :=/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion rules\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the wrapper's decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 61199867 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/rules/challenge] apps/bff/agent_bank.go sends exactly one of {rules}, {rollback_to}, {template} or {boost: {rule, value, until}} when Agent Wallets, Chat or a room asks what a change would do to an agent's rules before saving it (B55.14, for Lens B55.13); Lens decodes it with DisallowUnknownFields and refuses a body naming none or more than one with 400, so a renamed field is loud" \
    "talyvor-lens internal/economy/agent_rules_loosen.go" \
    "[ \"\$(grep -A6 -F 'type RulesProposal struct {' internal/economy/agent_rules_loosen.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"boost rollback_to rules template\" ] && [ \"\$(sed -n '/^type RulesProposal struct {/,/^}/p' internal/economy/agent_rules_loosen.go | sed '1d' | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type RulesProposal struct {/,/^}/p' internal/economy/agent_rules_loosen.go | sed '1d' | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?RulesProposal\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, and a missing anchor yields the EMPTY set or a zero count — which fails this comparison rather than passing it; and two clauses say RulesProposal's declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). The boost's keys are the boosts route's, asked in its own entry. Run against lens main 61199867 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/rules/boosts] apps/bff/agent_bank.go sends {rule, value, until, assertion} when Agent Wallets raises one of an agent's limits until a time (B28.32), the assertion a passkey's signature once the workspace has a key (B55.14, for Lens B55.13); Lens decodes it with DisallowUnknownFields and refuses an empty rule or a missing until with 400, and a value that is not above the limit with its sentence, so a renamed field is loud" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A8 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/rules/boosts\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion rule until value\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. B55.14 adds assertion. Run against lens main 61199867 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/portfolios/{pfID}/orders] apps/bff/wallet_holdings.go sends {instrument, side, type, quantity_micros, limit_price_usd} and never mode when Agent Wallets places a simulated order (B22.12); Lens decodes it into economy.SimOrderInput and refuses an unknown instrument, side or type or a quantity that is not positive, so those renames are loud, but a renamed limit_price_usd refuses a limit order and a renamed mode would make an unsent mode mean something else" \
    "talyvor-lens internal/economy/sim_trading.go" \
    "[ \"\$(grep -A8 -F 'type SimOrderInput struct {' internal/economy/sim_trading.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"instrument limit_price_usd mode quantity_micros side type\" ] && [ \"\$(grep -A3 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/portfolios/{pfID}/orders\", agentOrOwner(func(w http.ResponseWriter, req *http.Request, ws, agentID string) {' cmd/lens/sim_trading_handler.go | sed '/NewDecoder/q' | grep -c 'var in economy.SimOrderInput')\" = 1 ] && [ \"\$(sed -n '/^type SimOrderInput struct {/,/^}/p' internal/economy/sim_trading.go | sed '1d' | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type SimOrderInput struct {/,/^}/p' internal/economy/sim_trading.go | sed '1d' | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?SimOrderInput\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; both windows are BOUNDED (the struct at its closing brace, the route at its decoder line), and a missing anchor yields the EMPTY set or a zero count — which fails this comparison rather than passing it; and two clauses say SimOrderInput's declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main d68b432 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/passkeys] apps/bff/agent_bank.go sends {credential_id, name, public_key, client_data_json, authenticator_data, assertion} when a phone registers the passkey that signs approvals (B19.10), the assertion an existing key's signature once the workspace has one (B50.22, for Lens B50.20); Lens refuses a registration missing any of the four ceremony fields, so those renames are loud, but a renamed name is dropped silently and the passkey is listed unnamed" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A12 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/passkeys\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion authenticator_data client_data_json credential_id name public_key\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main a31ee2bd before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/approvals/{approvalID}/approve] apps/bff/agent_bank.go sends {assertion: {credential_id, client_data_json, authenticator_data, signature, device_id, challenge}, always_allow: {amount_ulxc, per}, reason, note} when an approval is approved or declined with Face ID (B19.10), approved and its payee always allowed (B41.4), declined saying why (B55.19, reason on deny only), or either with a note for the record (B28.42, for Lens B28.317; a renamed note is silent: the decision is taken and the record keeps no note); a renamed field is refused as no assertion or an invalid one, so every rename here is loud — a signed approval that Lens cannot read is refused, never taken unsigned" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A10 -F 'decide := func(approve bool) http.HandlerFunc {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"always_allow assertion note reason\" ] && [ \"\$(sed -n '/^type PayeeAllowance struct/,/^}/p' internal/economy/agent_rules.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_ulxc per\" ] && [ \"\$(sed -n '/^type PayeeAllowance struct/,/^}/p' internal/economy/agent_rules.go | sed '1d' | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type PayeeAllowance struct/,/^}/p' internal/economy/agent_rules.go | sed '1d' | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?PayeeAllowance\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ] && [ \"\$(sed -n '/^type Assertion struct/,/^}/p' internal/passkey/passkey.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"authenticator_data challenge client_data_json credential_id device_id signature\" ] && [ \"\$(sed -n '/^type Assertion struct/,/^}/p' internal/passkey/passkey.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Assertion struct/,/^}/p' internal/passkey/passkey.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?Assertion\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/passkey | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; both windows are BOUNDED, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say Assertion's declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). B41.4 adds always_allow and PayeeAllowance {amount_ulxc, per}, and the device key's device_id and challenge (B40.4) the BFF already forwards; B55.19 adds reason (Lens B55.18), and B28.42 adds note (Lens B28.317). Run against lens main 12f8b563 before B28.42: it settled. Against lens main 60562b0c the decide window settles with note, and the PayeeAllowance clause does not: Lens added amount_minor (FOUND.md, 29 Nov)."

cannot "[POST /v1/workspaces/{wsID}/agents/approvals/{approvalID}/challenge] apps/bff/agent_bank.go sends {always_allow: {amount_ulxc, per}} when an approval is approved and its payee always allowed with Face ID (B54.34, for Lens B54.29); Lens signs the allowance into the challenge, so a renamed field asks for a challenge without it and the approve that carries always_allow is refused 403 — loud, never an allowance saved unsigned" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/approvals/{approvalID}/challenge\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"always_allow\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. PayeeAllowance's own fields are the approve entry's clauses above. Run against lens main c5556d98 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/resume] apps/bff/agent_bank.go sends {assertion: {credential_id, client_data_json, authenticator_data, signature, device_id, challenge}} when the owner resumes an agent, or every agent at /agents/resume-all, with Face ID (B41.8, for Lens B41.108); once the workspace has a passkey or device key a renamed field is refused 403 as no assertion and the agent stays paused, so every rename here is loud — never a resume taken unsigned" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A6 -F 'authorizeResume := func(w http.ResponseWriter, req *http.Request, agentID string) bool {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. The assertion's own fields are the approval entry's passkey.Assertion clauses above. Run against lens main 579b0426 before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/second-approver] apps/bff/second_approver.go sends {user_id, above_minor, currency, assertion: {credential_id, client_data_json, authenticator_data, signature, device_id, challenge}} when a Business owner sets or clears the second approver from Settings, Team and roles, signed over the challenge for that line at …/second-approver/challenge with {user_id, above_minor, currency} (B28.40, for Lens B28.315); a renamed user_id or above_minor is refused 400 as an invalid line, and a renamed currency 400 as not GBP, EUR, USD or USDC, so a rename is loud" \
    "talyvor-lens cmd/lens/second_approver_handler.go" \
    "[ \"\$(grep -qF 'r.Put(\"/v1/workspaces/{wsID}/second-approver\", businessOwnerOnly(func(w http.ResponseWriter, req *http.Request, by string) {' cmd/lens/second_approver_handler.go && sed -n '/^[[:space:]]*type body struct {/,/^[[:space:]]*}/p' cmd/lens/second_approver_handler.go | grep -q '^[[:space:]]*economy.SecondApprover\$' && { sed -n '/^[[:space:]]*type body struct {/,/^[[:space:]]*}/p' cmd/lens/second_approver_handler.go; sed -n '/^type SecondApprover struct {/,/^}/p' internal/economy/second_approver.go; } | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"above_minor assertion currency set_at set_by user_id\" ] && [ \"\$(sed -n '/^[[:space:]]*type body struct {/,/^[[:space:]]*}/p' cmd/lens/second_approver_handler.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = 3 ] && [ \"\$(sed -n '/^[[:space:]]*type body struct {/,/^[[:space:]]*}/p' cmd/lens/second_approver_handler.go | grep -c 'json:')\" = 1 ] && [ \"\$(sed -n '/^type SecondApprover struct {/,/^}/p' internal/economy/second_approver.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type SecondApprover struct {/,/^}/p' internal/economy/second_approver.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?body\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' cmd/lens | wc -l | tr -d ' ')\" = 0 ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?SecondApprover\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the handler's body embeds economy.SecondApprover, so its bind tags are that struct's and the body's own assertion: the body window holds exactly its type line, the embed and the tagged assertion, the embedded struct's field lines are all tagged, and neither type has its own (Un)MarshalJSON. A missing anchor or a body that no longer embeds it yields the EMPTY set, which fails this comparison rather than passing it. set_by and set_at are bound and never sent (Lens's checkSecondApprover keeps only user_id, above_minor and currency, and sets set_by from the session). Run against lens main a2c8494 before this merge (B28.40): it settles."

cannot "[PUT /v1/workspaces/{wsID}/account/money-kind] apps/bff/workspace_account.go sends {money_kind, assertion: {credential_id, client_data_json, authenticator_data, signature, device_id, challenge}} when the owner changes the workspace's kind of money from Settings, signed over the challenge for that kind at …/account/money-kind/challenge with {money_kind} (B59.12, for Lens B59.46); a renamed money_kind is refused 400 and a renamed assertion 403 as unsigned, and the kind is unchanged, so every rename here is loud — never a kind changed unsigned" \
    "talyvor-lens cmd/lens/workspace_money_kind_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Put(\"/v1/workspaces/{wsID}/account/money-kind\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/workspace_money_kind_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion money_kind\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. The assertion's own fields are the approval entry's passkey.Assertion clauses above. Run against lens main f382cc6 before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/plan] apps/bff/workspace_plan.go sends {plan} when the owner changes the account's plan from Settings, Plan (B61.59, for Lens B61.57); members is Lens's too and is not sent, so Lens checks the agents alone; a renamed plan is refused 400 as a body with no plan, and the plan is unchanged, so the rename is loud — never a plan changed to one nobody chose" \
    "talyvor-lens cmd/lens/plan_gates_handler.go" \
    "[ \"\$(grep -A12 -F 'func newWorkspacePlanChangeHandler(pool *pgxpool.Pool, paidRefused bool) http.HandlerFunc {' cmd/lens/plan_gates_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"members plan\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 84b6436 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/keys/enrolments/{id}/approve] apps/bff/agent_bank.go sends {assertion: {credential_id, client_data_json, authenticator_data, signature, device_id, challenge}} when a key the workspace has lets in a key waiting from another device (B55.3, for Lens B55.1); a renamed field is refused as no assertion or an invalid one and the key keeps waiting, so every rename here is loud — never a key let in unsigned" \
    "talyvor-lens cmd/lens/key_enrolments_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/keys/enrolments/{id}/approve\", keyOwnerOnly(ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/key_enrolments_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. The assertion's own fields are the approval entry's passkey.Assertion clauses above. Run against lens main 1785b52d before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/keys/recovery-code] apps/bff/key_recovery.go sends {assertion: {credential_id, client_data_json, authenticator_data, signature, device_id, challenge}} when the owner makes a new recovery code with a key the workspace has (B55.54, for Lens B55.48); a renamed field is refused as no assertion and the old code keeps working, so every rename here is loud — never a code made unsigned" \
    "talyvor-lens cmd/lens/key_recovery_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/keys/recovery-code\", keyOwnerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/key_recovery_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. The assertion's own fields are the approval entry's passkey.Assertion clauses above. Run against lens main 4cda714f before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/keys/recover] apps/bff/key_recovery.go sends {code, passkey | device} when the owner gets a key back with the recovery code, and {passkey | device} to …/keys/recover/complete after the 72 hours (B55.54, for Lens B55.48); a renamed field is refused 400 or 403 and no key is added, so every rename here is loud — never a key added without the code or the wait" \
    "talyvor-lens cmd/lens/key_recovery_handler.go" \
    "[ \"\$(sed -n '/^type recoveryKeyBody struct/,/^}/p' cmd/lens/key_recovery_handler.go | grep -E '^.[A-Z}]' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"code device passkey\" ] && [ \"\$(sed -n '/^type recoveryKeyBody struct/,/^}/p' cmd/lens/key_recovery_handler.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type recoveryKeyBody struct/,/^}/p' cmd/lens/key_recovery_handler.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?recoveryKeyBody\) (Marshal|Unmarshal)JSON\(' --include='*.go' cmd/lens | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the first clause reads only the struct's top-level fields (one indent, or the closing brace of a nested key that carries its tag), and a missing struct yields the EMPTY set — which fails this comparison rather than passing it. ⚠ AND TWO CLAUSES SAY THE DECLARATION IS STILL THE WIRE: every field line is tagged (each nested key's untagged opening line is balanced by its tagged closing brace, so an added untagged field still makes the counts differ, measured), and no (Un)MarshalJSON of its own. The passkey's and phone key's own fields are the passkey and device registration entries' clauses. Run against lens main 4cda714f before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/push/subscriptions] apps/bff/agent_bank.go sends {endpoint, keys: {p256dh, auth}} when a phone asks to be told of approvals (B19.10); Lens refuses a subscription whose endpoint or keys it cannot read, so every rename here is loud" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A12 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/push/subscriptions\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z0-9_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"auth endpoint keys p256dh\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 7af8a89 before this merge: it settles."

cannot "[DELETE /v1/workspaces/{wsID}/agents/push/subscriptions] apps/bff/agent_bank.go sends {endpoint} when a phone stops being told of approvals (B19.10); a renamed endpoint deletes nothing and answers success, so this rename is SILENT — the phone would go on being told" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Delete(\"/v1/workspaces/{wsID}/agents/push/subscriptions\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"endpoint\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 7af8a89 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/pause-all] apps/bff/agent_bank.go sends {reason} when the Agent Bank pauses every agent (B19.20); Lens pauses them whatever the body holds, so a renamed reason is dropped SILENTLY — every agent still stops, but the book and each refusal say no reason" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/pause-all\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"reason\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 5ebd674 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/pause] apps/bff/agent_bank.go sends {reason} when the Agent Bank pauses one agent (B19.20); Lens pauses it whatever the body holds, so a renamed reason is dropped SILENTLY — the agent still stops, but says no reason" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/pause\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"reason\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 5ebd674 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/schedules] apps/bff/agent_bank.go sends {to_agent_id, to_listing_id, to_payee_id, amount_ulxc, amount_minor, currency, memo, every, first_run_at, end_at}, and {assertion} once the workspace has a key (B28.480, for Lens B28.477), when the Agent Bank schedules a payment (B19.21) or the Pay screen a standing order to a saved outside payee (B30.96, for Lens B30.18); the same body without its assertion goes to …/schedules/challenge. Lens refuses a schedule with no payee or an unknown period, and an unsigned one on a keyed workspace, so those renames are loud, but a renamed memo is dropped SILENTLY, a renamed first_run_at starts the schedule now and a renamed end_at never ends it" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go, internal/economy/agent_schedules_signed.go" \
    "[ \"\$( { sed -n '/^type ScheduleCreate struct {/,/^}/p' internal/economy/agent_schedules_signed.go; grep -A14 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/schedules\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q'; } | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_minor amount_ulxc assertion currency end_at every first_run_at memo network to_agent_id to_crypto to_listing_id to_payee_id\" ] && [ \"\$(sed -n '/^type ScheduleCreate struct {/,/^}/p' internal/economy/agent_schedules_signed.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type ScheduleCreate struct {/,/^}/p' internal/economy/agent_schedules_signed.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?ScheduleCreate\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; since B28.477 the handler decodes economy.ScheduleCreate plus its assertion, so both are read: the struct up to its closing brace and the handler up to its decoder line, and a missing anchor yields a SMALLER set — which fails this comparison rather than passing it. B48.57 adds to_crypto and network (Lens B48.13). Run against lens main ebcbe54 before this merge: it settles."

cannot "[PATCH /v1/workspaces/{wsID}/agents/schedules/{scheduleID}] apps/bff/agent_bank.go sends only the fields the owner changed of {to_agent_id, to_payee_id, amount_ulxc, amount_minor, memo, every, next_run_at, end_at}, and {assertion} when the edit lets it pay more on a keyed workspace (B28.480, for Lens B28.477), when the Agent Bank or Pay edits a schedule (B28.77, for Lens B28.347's ScheduleEdit); the same edit without its assertion goes to …/schedules/{scheduleID}/challenge. Lens keeps every field it does not read, so a renamed key is dropped SILENTLY: the edit answers 200 and changes nothing" \
    "talyvor-lens internal/economy/agent_schedules.go, cmd/lens/agent_accounts_handler.go" \
    "[ \"\$( { sed -n '/^type ScheduleEdit struct/,/^}/p' internal/economy/agent_schedules.go; grep -A6 -F 'r.Patch(\"/v1/workspaces/{wsID}/agents/schedules/{scheduleID}\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q'; } | grep -o 'json:.[a-z_,]*' | sed 's/json:.//' | sed 's/,.*//' | LC_ALL=C sort | tr '\n' ' ')\" = \"amount_minor amount_ulxc assertion end_at every memo next_run_at to_agent_id to_payee_id \" ] && [ \"\$(sed -n '/^type ScheduleEdit struct/,/^}/p' internal/economy/agent_schedules.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type ScheduleEdit struct/,/^}/p' internal/economy/agent_schedules.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?ScheduleEdit\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the WHOLE json-tag set of the struct Lens decodes the edit into, plus the handler's assertion up to its decoder line (B28.477), and two clauses say the declaration is still the wire (every field line tagged, no (Un)MarshalJSON in the package). Run against lens main bc65a2e before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/agents/{agentID}/topup] apps/bff/agent_bank.go sends {below_ulxc, to_ulxc} when the Agent Bank sets an automatic top-up (B19.21); Lens refuses a top-up whose target is not above its floor, so a renamed key is a 400 and nothing is set — loud" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A8 -F 'r.Put(\"/v1/workspaces/{wsID}/agents/{agentID}/topup\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"below_ulxc to_ulxc\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 5ebd674 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/prompt-schedules] apps/bff/prompt_schedules.go sends {prompt, provider, model, every, first_run_at} when Chat schedules a prompt on an agent's wallet (B28.377, for B28.125); the BFF refuses an empty prompt, an unknown provider or period and a time gone before Lens is asked, so a renamed key upstream is a ZERO VALUE Lens stores: a renamed first_run_at runs the prompt now, a renamed every runs it once" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A14 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/prompt-schedules\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"every first_run_at model prompt provider\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Until B28.125 mounts the route in talyvor-lens it does not settle."

cannot "[POST /v1/workspaces/{wsID}/chat-shares] apps/bff/chat_shares.go sends {conversation_id, title, messages} when Chat shares a conversation as a link (B28.127); the BFF refuses an empty title or conversation id and a turn that is neither a question nor an answer with words before Lens is asked, so a renamed key upstream is a ZERO VALUE Lens stores: a renamed messages shares an empty chat, a renamed conversation_id leaves Share unable to find its own link to turn it off" \
    "talyvor-lens cmd/lens/chat_shares_handler.go" \
    "[ \"\$(grep -A14 -F 'r.Post(\"/v1/workspaces/{wsID}/chat-shares\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/chat_shares_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"conversation_id messages title\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Until the talyvor-lens item after B28.127 mounts the route it does not settle."

cannot "[POST /v1/workspaces/{wsID}/marketplace/listings] apps/bff/marketplace.go sends market.Draft when the marketplace publishes a listing (B20.3), with its remix terms and parents (B32.58) and never its offers or capabilities; Lens refuses a listing with no kind, title or artifact, so those renames are loud, but Lens decodes it without DisallowUnknownFields, so a renamed price, visibility, description or changelog is dropped SILENTLY — a paid listing published free, or a private one public — and a renamed remix_policy or parents SILENTLY publishes a remix that pays its original nothing" \
    "talyvor-lens internal/market/market.go" \
    "[ \"\$(grep -A20 -F 'type Draft struct {' internal/market/market.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"age_rating artifact capabilities changelog content_labels description kind offers parents price_per_use_ulxc remix_policy remix_share_bps title visibility\" ] && [ \"\$(sed -n '/^type Draft struct/,/^}/p' internal/market/market.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Draft struct/,/^}/p' internal/market/market.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?Draft\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/market | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main cc340af before this merge (B32.58): it settles. Run again against lens main 70fae82 with B41.85's age_rating and content_labels: it settles."

cannot "[POST /v1/workspaces/{wsID}/marketplace/listings/{listingID}/use] apps/bff/marketplace.go sends market.UseRequest {version, model, input, variables, max_price_usd_micros} when the marketplace uses a listing (B20.3), its ceiling the price the page showed (B54.49); a renamed input or variables is refused (an agent, skill or prompt needs them), so those renames are loud, but a renamed model SILENTLY runs the listing on its own model, a renamed version on its latest, and a renamed max_price_usd_micros SILENTLY bills a use at whatever the seller now charges" \
    "talyvor-lens internal/market/use.go" \
    "[ \"\$(grep -A24 -F 'type UseRequest struct {' internal/market/use.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"input max_price_usd_micros model variables version\" ] && [ \"\$(sed -n '/^type UseRequest struct/,/^}/p' internal/market/use.go | grep -vE '^[[:space:]]+[a-z_]' | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type UseRequest struct/,/^}/p' internal/market/use.go | grep -vE '^[[:space:]]+[a-z_]' | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?UseRequest\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/market | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON; an unexported field line, such as bindRun's, is left out first because encoding/json never puts it on the wire). Run against lens main 02e54ea before this merge: it settles. Run again against lens main 3297200 with B32.23's max_price_usd_micros (B54.49): it settles."

cannot "[POST /v1/workspaces/{wsID}/marketplace/shares] apps/bff/market_chat_shares.go sends {listing_id} when a person shares a Marketplace listing in a chat (B68.108, Lens B68.62); Lens decodes it with DisallowUnknownFields, so a renamed key is a 400 and nothing is shared — loud" \
    "talyvor-lens cmd/lens/market_chat_share_handler.go" \
    "[ \"\$(grep -A5 -F 'r.Post(\"/v1/workspaces/{wsID}/marketplace/shares\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/market_chat_share_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"listing_id\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 32972001 before this merge (B68.108): it settles."

cannot "[POST /v1/workspaces/{wsID}/marketplace/shares/{ref}/use] apps/bff/market_chat_shares.go sends market.UseRequest {version, model, input, variables, max_price_usd_micros} when a person presses Hire on a listing's card in a chat (B68.108, Lens B68.62), the listing use's own body and code; as on that route a renamed input or variables is refused (an agent, skill or prompt needs them), so those renames are loud, but a renamed model SILENTLY runs the listing on its own model, a renamed version on its latest, and a renamed max_price_usd_micros SILENTLY drops the ceiling so a raised price is paid" \
    "talyvor-lens cmd/lens/market_chat_share_handler.go" \
    "[ \"\$(sed -n '/^type UseRequest struct/,/^}/p' internal/market/use.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"input max_price_usd_micros model variables version\" ] && [ \"\$(sed -n '/^type UseRequest struct/,/^}/p' internal/market/use.go | grep -vE '^[[:space:]]+[a-z]' | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type UseRequest struct/,/^}/p' internal/market/use.go | grep -vE '^[[:space:]]+[a-z]' | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?UseRequest\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/market | wc -l | tr -d ' ')\" = 0 ] && [ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/marketplace/shares/{ref}/use\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/market_chat_share_handler.go | grep -c 'serveMarketUse(w, req,')\" = 1 ] && [ \"\$(grep -A1 -F 'func serveMarketUse(' cmd/lens/market_use_handler.go | grep -c 'var in market.UseRequest')\" = 1 ]   # in a talyvor-lens checkout; the WHOLE json-tag set of market.UseRequest, every one of them sent (UPSTREAM-BINDS-ONLY: none), every field line tagged once its unexported fields (never on the wire) are set aside, no custom (Un)MarshalJSON, and two clauses say the share's use still IS the listing use: the route calls serveMarketUse and serveMarketUse decodes market.UseRequest. Run against lens main 32972001 before this merge (B68.108): it settles."

cannot "[POST /v1/marketplace/listings/{listingID}/reports] apps/bff/marketplace.go sends {reason, details} when a workspace reports a listing (B20.11); Lens refuses a reason it does not know, so a renamed reason is a 400 and nothing is reported — loud — but a renamed details is dropped SILENTLY and the admin sees the report without its words" \
    "talyvor-lens cmd/lens/market_handler.go" \
    "[ \"\$(grep -A12 -F 'r.Post(\"/v1/marketplace/listings/{listingID}/reports\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/market_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"details reason\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 5ebd674 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/marketplace/listings/{listingID}/licences] apps/bff/marketplace.go sends market.LicenceRequest {offer_id, version} when the Licences page renews a rental or subscription that ended (B32.59), and never auto_renew (Lens's default for the offer's kind stands); a renamed offer_id is refused (the listing has no offer \"\"), so that rename is loud, but a renamed version SILENTLY renews on the latest version instead of the one the licence pinned" \
    "talyvor-lens internal/market/licences.go" \
    "[ \"\$(grep -A8 -F 'type LicenceRequest struct {' internal/market/licences.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"auto_renew offer_id version\" ] && [ \"\$(sed -n '/^type LicenceRequest struct/,/^}/p' internal/market/licences.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type LicenceRequest struct/,/^}/p' internal/market/licences.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?LicenceRequest\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/market | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 936c7ff before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/marketplace/listings/{listingID}/remix] apps/bff/marketplace.go sends {version} when a workspace presses Remix this or declares a held copy's original as a parent (B32.58); Lens reads 0 as the listing's latest version, so a renamed version SILENTLY accepts the remix licence of the latest version instead of the one named, and the grant's locked share is that version's" \
    "talyvor-lens cmd/lens/market_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/marketplace/listings/{listingID}/remix\", marketOwnerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/market_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"version\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main cc340af before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/marketplace/listings/{listingID}/versions] apps/bff/marketplace.go sends {artifact, changelog, parents} when a seller uploads a new version from the listing page (B28.162); Lens refuses a version with no artifact, so that rename is loud, but a renamed changelog SILENTLY publishes the version with an empty changelog" \
    "talyvor-lens cmd/lens/market_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/marketplace/listings/{listingID}/versions\", marketOwnerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/market_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"artifact changelog parents\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 6eba07c before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/marketplace/listings/{listingID}/content-labels] apps/bff/marketplace.go sends {age_rating, content_labels} when a seller changes their listing's rating and labels (B41.85); Lens refuses an empty or unknown age_rating, so that rename is loud, but a renamed content_labels SILENTLY clears every label the seller declared and a workspace hiding one of them is shown the listing" \
    "talyvor-lens cmd/lens/market_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Put(\"/v1/workspaces/{wsID}/marketplace/listings/{listingID}/content-labels\", marketOwnerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/market_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"age_rating content_labels\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 70fae82 before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/marketplace/content-filter] apps/bff/marketplace.go sends {max_age_rating, blocked_labels} when a workspace saves its content filter (B41.85); Lens refuses an empty or unknown max_age_rating, so that rename is loud, but a renamed blocked_labels SILENTLY saves a filter that hides no label and the workspace is shown what it asked to hide" \
    "talyvor-lens cmd/lens/market_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Put(\"/v1/workspaces/{wsID}/marketplace/content-filter\", marketOwnerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/market_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"blocked_labels max_age_rating\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 70fae82 before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/marketplace/seller-tax] apps/bff/marketplace.go sends sellertax.Input {seller_type, first_name, middle_name, last_name, legal_name, address, country, tins, date_of_birth, company_registration_number, vat_number, account_identifier, account_holder, self_billing_agreed_version} when a seller saves their tax details (B32.60), with tins, date_of_birth and account_identifier null to keep what Lens has sealed; Lens refuses a seller_type it does not know, so that rename is loud, but any other renamed key is SILENTLY saved empty — the details read incomplete and, after the third request, the seller's payouts are held" \
    "talyvor-lens internal/sellertax/sellertax.go" \
    "[ \"\$(sed -n '/^type Input struct {/,/^}/p' internal/sellertax/sellertax.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"account_holder account_identifier address company_registration_number country date_of_birth first_name last_name legal_name middle_name self_billing_agreed_version seller_type tins vat_number\" ] && [ \"\$(sed -n '/^type Input struct/,/^}/p' internal/sellertax/sellertax.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Input struct/,/^}/p' internal/sellertax/sellertax.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?Input\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/sellertax | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main a100f68 before this merge: it settles."

cannot "[POST /v1/admin/marketplace/listings/{listingID}/takedown] apps/bff/market_review.go sends {reason} when the operator takes a listing down (B20.12); Lens refuses an empty reason, so a renamed reason is a 400 and nothing is taken down — loud" \
    "talyvor-lens cmd/lens/market_handler.go" \
    "[ \"\$(grep -A12 -F 'func newMarketTakedownHandler(store *market.Store, refunder market.Refunder) http.Handler {' cmd/lens/market_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"reason\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 04a2fb9 before this merge: it settles."

cannot "[POST /v1/admin/operator-audit/record] apps/bff/operator_audit.go sends {action, target, detail} when it records an operator action in the trail (B27.29); Lens takes the actor from X-Talyvor-Operator and the time from its own clock, so it binds actor and at too and this app sends neither; a renamed action is refused (an action is required), so that rename is loud, but a renamed target or detail is dropped SILENTLY and the trail says what was done without saying to what" \
    "talyvor-lens cmd/lens/operator_audit_handler.go" \
    "[ \"\$(grep -A12 -F 'func newOperatorAuditRecordHandler(store operatorAuditStore) http.Handler {' cmd/lens/operator_audit_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"action actor at detail target\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 3066899 before this merge: it settles."

cannot "[POST /v1/admin/tax/rates/import] apps/bff/operator_tax.go sends {csv} when the operator loads a tax rates file on the Tax page (B32.63); Lens refuses an empty or unreadable file, so a renamed csv is a 400 and nothing is loaded — loud" \
    "talyvor-lens cmd/lens/tax_admin_handler.go" \
    "[ \"\$(grep -A12 -F 'func newTaxRatesImportHandler(store taxAdmin) http.Handler {' cmd/lens/tax_admin_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"csv\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Lens main 56f6337 does not register this route yet: B32.101 adds it, and this is the first thing to run once it lands."

cannot "[POST /v1/admin/tax/registrations] apps/bff/operator_tax.go sends {jurisdiction, scheme, number, effective_from} when the operator records one of Talyvor's tax registrations (B32.63); Lens refuses a missing field or a bad day, so every rename is a 400 and nothing is recorded — loud" \
    "talyvor-lens cmd/lens/tax_admin_handler.go" \
    "[ \"\$(grep -A12 -F 'func newTaxRegistrationAddHandler(store taxAdmin) http.Handler {' cmd/lens/tax_admin_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"effective_from jurisdiction number scheme\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Lens main 56f6337 does not register this route yet: B32.101 adds it, and this is the first thing to run once it lands."

cannot "[POST /v1/admin/platform-reports] apps/bff/operator_tax.go sends {year, funding, format} when the operator runs the year's platform report on the Tax page (B32.63); Lens takes the actor from X-Talyvor-Operator, so it binds actor too and this app never sends it; a renamed year is refused (no year), so that rename is loud, but a renamed funding SILENTLY runs the live report when test was asked for, and a renamed format answers CSV" \
    "talyvor-lens cmd/lens/platform_report_handler.go" \
    "[ \"\$(grep -A12 -F 'func newPlatformReportExportHandler(g *platformreport.Generator) http.Handler {' cmd/lens/platform_report_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"actor format funding year\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 56f6337 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/marketplace/payouts/connect] apps/bff/marketplace.go sends {country, email} when a seller connects a Stripe account for payouts (B20.6, B35.10: email is the signed-in person's, none for a synthetic session); a renamed country is dropped SILENTLY and Stripe makes the account in Lens's default country, which Stripe then will not change; a renamed email leaves a real owner refused for want of one" \
    "talyvor-lens cmd/lens/market_payout_handler.go" \
    "[ \"\$(grep -A12 -F 'r.Post(\"/v1/workspaces/{wsID}/marketplace/payouts/connect\", marketOwnerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/market_payout_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"country email\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 902d178 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/verification/contact] apps/bff/verification.go sends {email, phone} when the owner confirms their email and phone on the Verification screen (B30.116); Lens decodes all three checks into one economy.VerificationRequest and refuses a missing or malformed email or phone, so either rename is a 400 and no check is made — loud" \
    "talyvor-lens cmd/lens/verification_handler.go" \
    "grep -qF 'r.Post(\"/v1/workspaces/{wsID}/verification/contact\", check(economy.LevelContact))' cmd/lens/verification_handler.go && grep -qF 'var in economy.VerificationRequest' cmd/lens/verification_handler.go && [ \"\$(grep -A12 -F 'type VerificationRequest struct {' internal/economy/verification.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"address company_number country date_of_birth directors email name people_with_significant_control phone\" ] && [ \"\$(sed -n '/^type VerificationRequest struct/,/^}/p' internal/economy/verification.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type VerificationRequest struct/,/^}/p' internal/economy/verification.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?VerificationRequest\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.VerificationRequest, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 477505a before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/verification/identity] apps/bff/verification.go sends {name, country, date_of_birth, address, return_to} when the owner has their identity checked on the Verification screen (B30.116) or sign-up's last step (B61.46, the home address Lens B61.45 takes; B65.2, return_to, the page Persona sends the person back to, by name, Lens B65.1); Lens refuses a missing name, a country that is not an ISO code or a date of birth that is not YYYY-MM-DD, so every rename is a 400 and no check is made — loud" \
    "talyvor-lens cmd/lens/verification_handler.go" \
    "grep -qF 'r.Post(\"/v1/workspaces/{wsID}/verification/identity\", check(economy.LevelIdentity))' cmd/lens/verification_handler.go && grep -qF 'var in economy.VerificationRequest' cmd/lens/verification_handler.go && [ \"\$(sed -n '/^type VerificationRequest struct/,/^}/p' internal/economy/verification.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"address company_number country date_of_birth directors email name people_with_significant_control phone return_to\" ] && [ \"\$(sed -n '/^type VerificationRequest struct/,/^}/p' internal/economy/verification.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type VerificationRequest struct/,/^}/p' internal/economy/verification.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?VerificationRequest\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.VerificationRequest, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 5a88ec22 before this merge (B65.2): it settles."

cannot "[POST /v1/workspaces/{wsID}/verification/company] apps/bff/verification.go sends {name, country, company_number, directors, people_with_significant_control} when the owner has their company checked on the Verification screen (B30.116); Lens refuses a missing name, country, company number or directors, so those renames are loud, but a renamed people_with_significant_control is dropped SILENTLY and the company is checked without the people who control it" \
    "talyvor-lens cmd/lens/verification_handler.go" \
    "grep -qF 'r.Post(\"/v1/workspaces/{wsID}/verification/company\", check(economy.LevelCompany))' cmd/lens/verification_handler.go && grep -qF 'var in economy.VerificationRequest' cmd/lens/verification_handler.go && [ \"\$(grep -A12 -F 'type VerificationRequest struct {' internal/economy/verification.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"address company_number country date_of_birth directors email name people_with_significant_control phone\" ] && [ \"\$(sed -n '/^type VerificationRequest struct/,/^}/p' internal/economy/verification.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type VerificationRequest struct/,/^}/p' internal/economy/verification.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?VerificationRequest\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.VerificationRequest, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 477505a before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/terms/{capability}/accept] apps/bff/capability_terms.go sends {version} when the owner accepts a capability's terms on the Capability terms screen (B30.103); Lens refuses a body whose version is missing or not positive with 400, so a renamed field is loud" \
    "talyvor-lens cmd/lens/capability_terms_handler.go" \
    "[ \"\$(grep -A16 -F 'r.Post(\"/v1/workspaces/{wsID}/terms/{capability}/accept\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/capability_terms_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"version\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 20735c7 before this merge: it settles."

cannot "[POST /v1/kya/verify] apps/bff/kya.go sends {credential} when the owner checks an agent's Know Your Agent credential on Agent Wallets (B30.103); Lens refuses a body whose credential is missing or blank with 400, so a renamed field is loud" \
    "talyvor-lens cmd/lens/kya_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/kya/verify\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/kya_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"credential\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 20735c7 before this merge: it settles."

cannot "[POST /v1/money/accounts] apps/bff/money_invoices.go sends {currency, agent_id} when the owner opens the company's or an agent's currency account on the Invoices screen (B30.97); Lens refuses a body whose currency is not GBP, EUR or USD with 400, so a renamed currency is loud, but a renamed agent_id opens the COMPANY's account SILENTLY" \
    "talyvor-lens cmd/lens/money_accounts_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/money/accounts\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"agent_id currency funding\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 345ae4d before this merge: it settles."

cannot "[POST /v1/money/invoices] apps/bff/money_invoices.go sends {account_id, customer_name, customer_email, customer_address, customer_vat_number, seller_vat_number, lines, due_date, remind_days_before, memo, send} when an invoice is issued on the Invoices screen (B30.97); Lens refuses a missing account, customer name, line or due date with 400 or 404, so those renames are loud, but a renamed send keeps the invoice a DRAFT silently and a renamed remind_days_before sends no reminder" \
    "talyvor-lens cmd/lens/money_invoices_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/invoices\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_invoices_handler.go && grep -qF 'var in economy.InvoiceRequest' cmd/lens/money_invoices_handler.go && [ \"\$(grep -A14 -F 'type InvoiceRequest struct {' internal/economy/money_invoices.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"account_id currency customer_address customer_email customer_name customer_vat_number due_date lines memo remind_days_before seller_vat_number send\" ] && [ \"\$(sed -n '/^type InvoiceRequest struct/,/^}/p' internal/economy/money_invoices.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type InvoiceRequest struct/,/^}/p' internal/economy/money_invoices.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?InvoiceRequest\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.InvoiceRequest, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 345ae4d before this merge: it settles."

cannot "[POST /v1/pay/{token}/agent] apps/bff/money_invoices.go sends {agent_id, funding} when a signed-in visitor pays an invoice from one of their agents on its pay page (B30.97); Lens refuses a body whose agent_id is missing with 400, so that rename is loud, but a renamed funding is read as its zero value and Lens then takes the account's default" \
    "talyvor-lens cmd/lens/money_invoices_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/pay/{token}/agent\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_invoices_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"agent_id funding\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 345ae4d before this merge: it settles."

cannot "[POST /v1/money/payees] apps/bff/money_pay.go sends {name, country, sort_code, account_number, iban, bic, routing_number, own} when the owner saves a payee outside Talyvor on the Pay screen (B30.96, for Lens B30.16; own, a bank of the owner's own that Wallets withdraws to, B59.52 for Lens B59.51); Lens refuses a payee with no name, no country or no one set of account details with 400, so those renames are loud, but a renamed bic saves the IBAN without it SILENTLY" \
    "talyvor-lens cmd/lens/money_payees_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/payees\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_payees_handler.go && grep -qF 'var in economy.OutsidePayee' cmd/lens/money_payees_handler.go && [ \"\$(grep -A24 -F 'type OutsidePayee struct {' internal/economy/money_payees.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"account_number bic check checked_at checked_by confirmed_at confirmed_by country created_at iban id name needs_confirmation own routing_number screening sort_code suggested_name workspace_id\" ] && [ \"\$(sed -n '/^type OutsidePayee struct/,/^}/p' internal/economy/money_payees.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type OutsidePayee struct/,/^}/p' internal/economy/money_payees.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?OutsidePayee\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.OutsidePayee, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 9b88c14 before this merge: it settles."

cannot "[PUT /v1/money/budgets] apps/bff/money_search.go sends {agent_id, category, period, amount_minor, currency, timezone} when the owner sets a budget on the Budgets screen (B41.39, for Lens B41.139); Lens refuses a period that is not week or month, an unknown category, an amount that is not above zero or a currency that is not a code with 400, so those renames are loud, but a renamed agent_id SILENTLY budgets the owner's own wallet, a renamed category SILENTLY budgets all spending and a renamed timezone SILENTLY starts the period in UTC" \
    "talyvor-lens cmd/lens/money_budgets_handler.go" \
    "grep -qF 'r.Put(\"/v1/money/budgets\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_budgets_handler.go && grep -qF 'var in economy.SpendBudget' cmd/lens/money_budgets_handler.go && [ \"\$(grep -A16 -F 'type SpendBudget struct {' internal/economy/spend_budgets.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"agent_id amount_minor category currency id left_minor percent period period_end period_start spent_minor timezone\" ] && [ \"\$(sed -n '/^type SpendBudget struct/,/^}/p' internal/economy/spend_budgets.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type SpendBudget struct/,/^}/p' internal/economy/spend_budgets.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?SpendBudget\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.SpendBudget, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 7704299 before this merge: it settles."

cannot "[POST /v1/money/alerts/channels] apps/bff/money_search.go sends {kind, url} when the owner adds where alerts go on Agent Wallets (B28.66, for Lens B28.338); Lens refuses a kind that is not push, webhook or slack and a webhook or Slack url that is missing or malformed with 400, so a renamed kind or url is loud for webhook and Slack, but a renamed url on a push channel is never read, and a field Lens adds to the channel later is SILENTLY left empty" \
    "talyvor-lens cmd/lens/alert_channels_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/alerts/channels\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/alert_channels_handler.go && grep -qF 'var in economy.AlertChannel' cmd/lens/alert_channels_handler.go && [ \"\$(grep -A8 -F 'type AlertChannel struct {' internal/economy/alert_channels.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"added_by created_at id kind secret url\" ] && [ \"\$(sed -n '/^type AlertChannel struct/,/^}/p' internal/economy/alert_channels.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type AlertChannel struct/,/^}/p' internal/economy/alert_channels.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?AlertChannel\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.AlertChannel, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main aebaf2d before this merge: it settles."

cannot "[POST /v1/money/event-webhooks] apps/bff/money_webhooks.go sends {url, events} when the owner adds a wallet webhook in Settings › Wallet webhooks (B28.74, for Lens B28.344); Lens refuses a url that is not https on the public internet and an event that is not one of its types with 400, so a renamed url is loud, but a renamed events arrives EMPTY and SILENTLY sends the endpoint every event instead of the ones chosen" \
    "talyvor-lens cmd/lens/wallet_webhooks_handler.go" \
    "[ \"\$(grep -A12 -F 'r.Post(\"/v1/money/event-webhooks\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/wallet_webhooks_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"events url\" ] && [ \"\$(grep -A12 -F 'r.Post(\"/v1/money/event-webhooks\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/wallet_webhooks_handler.go | sed '/NewDecoder/q' | grep -c 'var in struct {')\" = 1 ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; the second clause says the tags read are the decoded struct's. Run against lens main d54e71b before this merge: it settles."

cannot "[PUT /v1/money/low-balance] apps/bff/money_search.go sends {agent_id, currency, threshold_minor} when the owner sets a low-balance alert on an agent's page (B28.61, for Lens B28.334); Lens refuses an empty agent_id, a currency that is not a code and a threshold that is not above zero with 400, so each of those renames is loud, but a field Lens adds to the threshold later is SILENTLY left empty" \
    "talyvor-lens cmd/lens/money_low_balance_handler.go" \
    "grep -qF 'r.Put(\"/v1/money/low-balance\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_low_balance_handler.go && grep -qF 'var in economy.BalanceThreshold' cmd/lens/money_low_balance_handler.go && [ \"\$(grep -A10 -F 'type BalanceThreshold struct {' internal/economy/low_balance_alerts.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"agent_id balance_minor below currency has_account id threshold_minor\" ] && [ \"\$(sed -n '/^type BalanceThreshold struct/,/^}/p' internal/economy/low_balance_alerts.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type BalanceThreshold struct/,/^}/p' internal/economy/low_balance_alerts.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?BalanceThreshold\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.BalanceThreshold, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 1daa532 before this merge: it settles."

cannot "[PUT /v1/money/allowances] apps/bff/money_search.go sends {agent_id, currency, amount_minor, day_of_month, sweep_back} when the owner sets an agent's monthly allowance on its page (B28.33, for Lens B28.309); Lens refuses a currency that is not GBP, EUR or USD, an amount that is not above zero and a day that is not 1 to 28 with 400, and an agent_id with no open account with 409, so those renames are loud, but a renamed sweep_back arrives false and the allowance SILENTLY never sweeps back" \
    "talyvor-lens cmd/lens/money_allowances_handler.go" \
    "grep -qF 'r.Put(\"/v1/money/allowances\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_allowances_handler.go && grep -qF 'var in economy.MoneyAllowance' cmd/lens/money_allowances_handler.go && [ \"\$(grep -A14 -F 'type MoneyAllowance struct {' internal/economy/money_allowances.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"agent_id amount_minor created_at currency day_of_month funding id next_run_at stopped_at sweep_back workspace_id\" ] && [ \"\$(sed -n '/^type MoneyAllowance struct/,/^}/p' internal/economy/money_allowances.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type MoneyAllowance struct/,/^}/p' internal/economy/money_allowances.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?MoneyAllowance\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.MoneyAllowance, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main d54e71b before this merge: it settles."

cannot "[POST /v1/money/task-budgets] apps/bff/money_search.go sends {agent_id, task, currency, amount_minor, expires_at, idempotency_key} when the owner gives an agent a budget for one task on its page (B28.34, for Lens B28.310); Lens refuses an empty task, a currency that is not GBP, EUR or USD, an amount that is not above zero and an end that has passed with 400, and an agent_id with no open account with 409, so those renames are loud, but a renamed idempotency_key arrives EMPTY and a Give retried after a lost answer SILENTLY pays the agent twice" \
    "talyvor-lens cmd/lens/money_task_budgets_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/task-budgets\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_task_budgets_handler.go && grep -qF 'var in economy.MoneyTaskBudget' cmd/lens/money_task_budgets_handler.go && [ \"\$(grep -A20 -F 'type MoneyTaskBudget struct {' internal/economy/money_task_budgets.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"agent_id amount_minor created_at currency detail ended_at expires_at fund_entry_id funding id idempotency_key return_entry_id returned_minor spent_minor status task workspace_id\" ] && [ \"\$(sed -n '/^type MoneyTaskBudget struct/,/^}/p' internal/economy/money_task_budgets.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type MoneyTaskBudget struct/,/^}/p' internal/economy/money_task_budgets.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?MoneyTaskBudget\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.MoneyTaskBudget, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 4f36568 before this merge: it settles."

cannot "[PUT /v1/money/spending/merchants] apps/bff/money_search.go sends {merchant, category} when the owner corrects a payment's category on the Spending screen (B53.8, for Lens B53.3); Lens refuses an empty merchant or an unknown category with 400, but a renamed category arrives EMPTY and SILENTLY forgets the merchant's correction instead of making one" \
    "talyvor-lens cmd/lens/money_spending_handler.go" \
    "[ \"\$(grep -A8 -F 'r.Put(\"/v1/money/spending/merchants\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_spending_handler.go | sed '/NewDecoder/q' | grep -oE 'var in struct\\{ [A-Za-z, ]+ string \\}' | sed -e 's/^var in struct{ //' -e 's/ string }\$//' -e 's/,/ /g' | tr 'A-Z' 'a-z' | tr -s ' ' '\\n' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"category merchant\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. The route decodes an untagged struct of string fields, which encoding/json matches case-insensitively, so its field names lower-cased are the keys it binds. Run against lens main 7704299 before this merge: it settles."

cannot "[PUT /v1/money/notices/settings] apps/bff/money_search.go sends {timezone, quiet_from, quiet_until, off} when the owner saves notice settings on the Spending screen (B53.8, for Lens B53.7); a renamed quiet_from or quiet_until SILENTLY clears the quiet hours, a renamed off SILENTLY switches every kind back on, a renamed timezone SILENTLY reads quiet hours in UTC" \
    "talyvor-lens cmd/lens/money_notices_handler.go" \
    "grep -qF 'r.Put(\"/v1/money/notices/settings\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_notices_handler.go && grep -qF 'var in economy.SpendNoticeSettings' cmd/lens/money_notices_handler.go && [ \"\$(grep -A8 -F 'type SpendNoticeSettings struct {' internal/economy/spend_notices.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"off quiet_from quiet_until timezone\" ] && [ \"\$(sed -n '/^type SpendNoticeSettings struct/,/^}/p' internal/economy/spend_notices.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type SpendNoticeSettings struct/,/^}/p' internal/economy/spend_notices.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?SpendNoticeSettings\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.SpendNoticeSettings, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire. Run against lens main 7704299 before this merge: it settles."

cannot "[PUT /v1/money/plan/income] apps/bff/money_search.go sends {payday, amount_minor, currency, payer} when the owner sets their payday on the Spending screen's month plan (B53.16, for Lens B53.15); Lens refuses a payday, amount or currency it cannot read with 400, but a renamed payer arrives EMPTY and SILENTLY counts any money in as the income" \
    "talyvor-lens cmd/lens/money_plan_handler.go" \
    "grep -qF 'r.Put(\"/v1/money/plan/income\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_plan_handler.go && grep -qF 'var in economy.SpendIncome' cmd/lens/money_plan_handler.go && [ \"\$(grep -A10 -F 'type SpendIncome struct {' internal/economy/spend_plan.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_minor confirmed currency payday payer set_at\" ] && [ \"\$(sed -n '/^type SpendIncome struct/,/^}/p' internal/economy/spend_plan.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type SpendIncome struct/,/^}/p' internal/economy/spend_plan.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?SpendIncome\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.SpendIncome, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main e0e2ff5b before this merge: it settles."

cannot "[POST /v1/money/physical-cards] apps/bff/physical_card.go sends {name_on_card, address {line1, line2, city, postcode, country}} when the owner orders a physical card (B53.12, for Lens B53.19); a renamed address key arrives EMPTY and Lens refuses the order 422 — loud, but the card is never ordered" \
    "talyvor-lens cmd/lens/money_physical_cards_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/physical-cards\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_physical_cards_handler.go && [ \"\$(grep -A20 -F 'r.Post(\"/v1/money/physical-cards\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_physical_cards_handler.go | sed '/^\t})/q' | grep -oE 'json:\"[a-z0-9_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"address name_on_card\" ]   # in a talyvor-lens checkout; the handler's window is BOUNDED at its closing '})', so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main before B53.19 merges: it does NOT settle, because Lens serves no physical-card route yet (the web app shows nothing until it does)."

cannot "[POST /v1/money/physical-cards/{id}/activate] apps/bff/physical_card.go sends {last4} when the owner activates a physical card on arrival (B53.12, for Lens B53.19); a renamed last4 arrives EMPTY and Lens refuses 422 — loud" \
    "talyvor-lens cmd/lens/money_physical_cards_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/physical-cards/{id}/activate\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_physical_cards_handler.go && [ \"\$(grep -A20 -F 'r.Post(\"/v1/money/physical-cards/{id}/activate\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_physical_cards_handler.go | sed '/^\t})/q' | grep -oE 'json:\"[a-z0-9_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"last4\" ]   # in a talyvor-lens checkout; the handler's window is BOUNDED at its closing '})', so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main before B53.19 merges: it does NOT settle, because Lens serves no physical-card route yet (the web app shows nothing until it does)."

cannot "[POST /v1/money/physical-cards/{id}/replace] apps/bff/physical_card.go sends {reason} when the owner reports a physical card lost, stolen or damaged (B53.12, for Lens B53.19); a renamed reason arrives EMPTY and Lens refuses 422 — loud, but the lost card is not frozen" \
    "talyvor-lens cmd/lens/money_physical_cards_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/physical-cards/{id}/replace\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_physical_cards_handler.go && [ \"\$(grep -A20 -F 'r.Post(\"/v1/money/physical-cards/{id}/replace\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_physical_cards_handler.go | sed '/^\t})/q' | grep -oE 'json:\"[a-z0-9_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"reason\" ]   # in a talyvor-lens checkout; the handler's window is BOUNDED at its closing '})', so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main before B53.19 merges: it does NOT settle, because Lens serves no physical-card route yet (the web app shows nothing until it does)."

cannot "[POST /v1/workspaces/{wsID}/requests] apps/bff/workspace_requests.go sends {kind, message} when a person asks for help, makes a complaint, asks to close the account or asks for the workspace's data (B59.28, Lens B59.27); Lens decodes it with DisallowUnknownFields, so a renamed key of either is refused 400 — loud, but nothing is filed" \
    "talyvor-lens cmd/lens/support_requests_handler.go" \
    "grep -qF 'r.Post(\"/v1/workspaces/{wsID}/requests\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/support_requests_handler.go && [ \"\$(grep -A20 -F 'r.Post(\"/v1/workspaces/{wsID}/requests\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/support_requests_handler.go | sed '/^\t})/q' | grep -oE 'json:\"[a-z0-9_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"kind message\" ]   # in a talyvor-lens checkout; the handler's window is BOUNDED at its closing '})', so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 36e2da0d before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/business] apps/bff/workspace_business.go sends {company_name, registration_number, country, people} when a Business workspace's owner saves the company details and the people with control (B59.31, Lens B59.30); Lens decodes them into economy.BusinessDetails, which also tags workspace_id, updated_by and updated_at that it sets itself, so a renamed key of the four is stored EMPTY and Lens refuses the empty name, number or country 400 — loud — but a renamed people is silently an empty list" \
    "talyvor-lens internal/economy/business_details.go" \
    "[ \"\$(sed -n '/^type BusinessDetails struct/,/^}/p' internal/economy/business_details.go | grep -o 'json:.[a-z_]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ' | sed 's/ \$//')\" = \"company_name country people registration_number updated_at updated_by workspace_id\" ] && [ \"\$(sed -n '/^type BusinessDetails struct/,/^}/p' internal/economy/business_details.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type BusinessDetails struct/,/^}/p' internal/economy/business_details.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?BusinessDetails\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the WHOLE json-tag set, so an added, removed or renamed field is a mismatch, AND the two clauses after it say the declaration is still the wire (see the WIRE-VERSUS-DECLARATION note). Run against lens main 98f3d374 before this merge: it settles."

cannot "[POST /v1/money/card-disputes] apps/bff/money_card_disputes.go sends {payment_id, reason} when the owner disputes a card payment (B59.25, Lens B59.24); a renamed payment_id arrives EMPTY and Lens refuses 400, and a renamed reason arrives EMPTY and Lens refuses 400 — loud, but nothing is disputed" \
    "talyvor-lens cmd/lens/card_disputes_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/card-disputes\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/card_disputes_handler.go && [ \"\$(grep -A20 -F 'r.Post(\"/v1/money/card-disputes\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/card_disputes_handler.go | sed '/^\t})/q' | grep -oE 'json:\"[a-z0-9_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"payment_id reason\" ]   # in a talyvor-lens checkout; the handler's window is BOUNDED at its closing '})', so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 67b9a836 before this merge: it settles."

cannot "[POST /v1/money/cards] apps/bff/money_cards.go sends {agent_id, purpose, currency, cards} when the owner asks for an agent's single-use cards (B28.49, Lens B46.10), with the screen's Idempotency-Key as the header; Lens decodes them into economy.CardBatch, which also tags id, workspace_id, idempotency_key, funding, total_minor, status, approved_by, approved_at and created_at that it sets itself or defaults (funding to test), so a renamed agent_id, currency or cards arrives EMPTY and Lens refuses 400 — loud — but a renamed purpose is silently a job with no words" \
    "talyvor-lens internal/economy/money_cards.go" \
    "grep -qF 'var in economy.CardBatch' cmd/lens/money_cards_handler.go && [ \"\$(sed -n '/^type CardBatch struct/,/^}/p' internal/economy/money_cards.go | grep -o 'json:.[a-z_]*' | sed 's/json:.//' | LC_ALL=C sort | tr '\n' ' ' | sed 's/ \$//')\" = \"agent_id approved_at approved_by cards created_at currency funding id idempotency_key purpose status total_minor workspace_id\" ] && [ \"\$(sed -n '/^type CardBatch struct/,/^}/p' internal/economy/money_cards.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type CardBatch struct/,/^}/p' internal/economy/money_cards.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \([A-Za-z_]+ \*?CardBatch\) (Marshal|Unmarshal)JSON\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the WHOLE json-tag set, so an added, removed or renamed field is a mismatch, AND the two clauses after it say the declaration is still the wire (see the WIRE-VERSUS-DECLARATION note). Run against lens main 1daa5325 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/scan-watches] apps/bff/scan.go sends {series, rule, z} when the owner starts a Scan agent on Scan agents (B52.28, for Lens B52.27); Lens refuses no series, an unknown rule or a z rule without a z with 400, so those renames are loud, but a renamed z under the range rule is SILENTLY dropped" \
    "talyvor-lens cmd/lens/scan_watches_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/scan-watches\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/scan_watches_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"rule series z\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main fc559eb3 before this merge: it settles."

cannot "[POST /v1/money/payees/{id}/confirm] apps/bff/money_pay.go sends {assertion} when the owner confirms a close or no-match payee with a passkey on the Pay screen (B30.96, for Lens B30.16); Lens refuses a confirmation with no assertion with 403, so the rename is loud" \
    "talyvor-lens cmd/lens/money_payees_handler.go" \
    "[ \"\$(grep -A9 -F 'r.Post(\"/v1/money/payees/{id}/confirm\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_payees_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 9b88c14 before this merge: it settles."

cannot "[POST /v1/money/payees/{id}/called] apps/bff/money_pay.go sends {assertion} when the owner confirms with a passkey on the Pay screen that they called a new payee (B41.11, for Lens B41.111); Lens refuses a confirmation with no assertion with 403 and the payee stays in its cooling-off, so the rename is loud" \
    "talyvor-lens cmd/lens/money_payees_handler.go" \
    "[ \"\$(grep -A9 -F 'r.Post(\"/v1/money/payees/{id}/called\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_payees_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 73ef9d40 before this merge: it settles."

cannot "[POST /v1/money/payouts/{id}/approve] apps/bff/money_pay.go sends {assertion} when the owner approves a payout batch on the Pay screen with a passkey or the phone's key over the batch's challenge (B58.6, for Lens B58.5); once the workspace has a key Lens refuses an approval with no assertion with 403 and pays nothing, so the rename is loud" \
    "talyvor-lens cmd/lens/money_payouts_handler.go" \
    "[ \"\$(grep -A14 -F 'r.Post(\"/v1/money/payouts/{id}/approve\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_payouts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 4cb6c38a before this merge: it settles."

cannot "[POST /v1/money/payees/{id}/details] apps/bff/money_pay.go sends {country, sort_code, account_number, iban, bic, routing_number, network, address, assertion} when the owner changes a saved payee's bank details with a passkey on the Pay screen (B41.12, for Lens B41.112); the challenge is signed over exactly the details sent, so a renamed account field changes the details to ones the passkey did not sign and Lens refuses it with 403, and a renamed assertion is refused with 403 too, so every rename is loud" \
    "talyvor-lens cmd/lens/money_payees_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/payees/{id}/details\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_payees_handler.go && grep -qF 'var in detailsBody' cmd/lens/money_payees_handler.go && [ \"\$( { grep -A40 -F 'type OutsidePayee struct {' internal/economy/money_payees.go | sed '/^}/q'; grep -A3 -F 'detailsBody struct {' cmd/lens/money_payees_handler.go | sed '/^\t}/q'; } | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"account_number address assertion bic called_at called_by check checked_at checked_by confirmed_at confirmed_by cooling_off_until country created_at details_changed_at held_until iban id name needs_confirmation network notice routing_number screening sort_code suggested_name workspace_id\" ] && [ \"\$(sed -n '/^type OutsidePayee struct/,/^}/p' internal/economy/money_payees.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type OutsidePayee struct/,/^}/p' internal/economy/money_payees.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?OutsidePayee\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route decodes detailsBody, economy.OutsidePayee embedded with the assertion beside it, so the key set is OutsidePayee's tags and assertion; the windows are BOUNDED at the closing braces, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say OutsidePayee's declaration is still the wire. Run against lens main aa7cda56 before this merge: it settles."

cannot "[POST /v1/money/payments] apps/bff/money_pay.go sends {account_id, payee_id, amount_minor, currency, reference, idempotency_key} when the owner pays a saved payee on the Pay screen (B30.96, for Lens B30.17); Lens refuses a payment with no payee, no positive amount or no currency with 400, so those renames are loud, but a renamed account_id pays from the COMPANY's account in the currency SILENTLY, a renamed reference reaches the payee blank and a renamed idempotency_key lets a retry pay twice" \
    "talyvor-lens cmd/lens/money_payments_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/payments\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_payments_handler.go && grep -qF 'economy.OutsidePayment' cmd/lens/money_payments_handler.go && grep -qE 'Assertion +[*]passkey[.]Assertion +.json:\"assertion\"' cmd/lens/money_payments_handler.go && [ \"\$( { grep -A24 -F 'type OutsidePayment struct {' internal/economy/money_payments.go | sed '/^\$/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//'; echo assertion; } | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"account_id agent_id amount_minor assertion created_at currency detail funding id idempotency_key partner partner_ref payee_id payee_name reference status updated_at value_ulxc workspace_id\" ] && [ \"\$(sed -n '/^type OutsidePayment struct/,/^\$/p' internal/economy/money_payments.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type OutsidePayment struct/,/^\$/p' internal/economy/money_payments.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?OutsidePayment\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.OutsidePayment, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). ⚠ BOTH WINDOWS END AT THE FIRST BLANK LINE, not the closing brace: below it the struct keeps two unexported fields (holdAccountID, at) that never reach the wire and carry no tag, which the closing-brace form would count as untagged. An exported field added below that blank line is outside this window. Run against lens main 9b88c14 before this merge: it settles. B54.35: the route also decodes \"assertion\", a person's signature over the payment's challenge (Lens B54.33, lens #1042), beside the payment; it settles once #1042 is on lens main."

cannot "[POST /v1/workspaces/{wsID}/money/instant-transfers/quote] apps/bff/instant_transfer.go sends {send_minor, send_currency, receive_currency, to, country} when the owner asks for an Instant transfer quote on Pay (B59.19, for Lens B59.14); Lens refuses a quote with no positive amount, a currency it does not send or deliver, or no recipient kind with 400, so those renames are loud, but a renamed country quotes a bank account's rail as if it had none and the send is then refused at the payee's country" \
    "talyvor-lens cmd/lens/instant_transfer_handler.go" \
    "grep -qF 'r.Post(\"/v1/workspaces/{wsID}/money/instant-transfers/quote\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/instant_transfer_handler.go && grep -qF 'var in economy.InstantQuoteRequest' cmd/lens/instant_transfer_handler.go && [ \"\$(sed -n '/^type InstantQuoteRequest struct {/,/^}/p' internal/economy/instant_transfer_quote.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"country receive_currency send_currency send_minor to\" ] && [ \"\$(sed -n '/^type InstantQuoteRequest struct/,/^}/p' internal/economy/instant_transfer_quote.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type InstantQuoteRequest struct/,/^}/p' internal/economy/instant_transfer_quote.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?InstantQuoteRequest\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 3b07526 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/money/instant-transfers] apps/bff/instant_transfer.go sends {quote_id, to_account_id or to_payee_id} with the browser's Idempotency-Key header when the owner sends an Instant transfer from an agent's account on Pay (B59.19, for Lens B59.15 to B59.17); Lens refuses a send with no quote_id or with neither or both recipients with 400, so those renames are loud; funding is never sent (Lens takes test), and idempotency_key goes up as the header, which Lens reads over the body's" \
    "talyvor-lens cmd/lens/instant_transfer_handler.go" \
    "grep -qF 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/money/instant-transfers\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/instant_transfer_handler.go && grep -qF 'req.Header.Get(\"Idempotency-Key\")' cmd/lens/instant_transfer_handler.go && [ \"\$(sed -n '/^type InstantSend struct {/,/^}/p' internal/economy/instant_transfer_send.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"funding idempotency_key quote_id to_account_id to_payee_id\" ] && [ \"\$(sed -n '/^type InstantSend struct/,/^}/p' internal/economy/instant_transfer_send.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type InstantSend struct/,/^}/p' internal/economy/instant_transfer_send.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?InstantSend\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 3b07526 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/crypto-sends] apps/bff/crypto_sends.go sends {to, network, token, amount_minor} for the quote (…/crypto-sends/quote) and the owner's challenge (…/crypto-sends/challenge, B48.50), and, with the browser's Idempotency-Key header, for the send itself with the owner's passkey {assertion} once the workspace signs (B48.36 and B48.50, for Lens B48.9 and B48.49); every key is loud: Lens refuses an address that is not 0x, an ENS name or a saved name, a network it does not serve, a token that is not USDC and an amount that is not positive with 400, and an owner's send with no assertion with 403 once the workspace has a passkey" \
    "talyvor-lens cmd/lens/agent_crypto_sends_handler.go, internal/economy/agent_crypto_sends.go" \
    "grep -qF 'signedBody := func(w http.ResponseWriter, req *http.Request) (economy.CryptoSendRequest, *passkey.Assertion, bool) {' cmd/lens/agent_crypto_sends_handler.go && [ \"\$( { sed -n '/^type CryptoSendRequest struct {/,/^}/p' internal/economy/agent_crypto_sends.go; grep -A6 -F 'signedBody := func(w http.ResponseWriter, req *http.Request) (economy.CryptoSendRequest, *passkey.Assertion, bool) {' cmd/lens/agent_crypto_sends_handler.go | sed '/NewDecoder/q'; } | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_minor assertion network to token\" ] && [ \"\$(grep -A6 -F 'signedBody := func(w http.ResponseWriter, req *http.Request) (economy.CryptoSendRequest, *passkey.Assertion, bool) {' cmd/lens/agent_crypto_sends_handler.go | sed '/NewDecoder/q' | grep -cE '^[[:space:]]+economy\\.CryptoSendRequest\$')\" = 1 ] && [ \"\$(sed -n '/^type CryptoSendRequest struct/,/^}/p' internal/economy/agent_crypto_sends.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type CryptoSendRequest struct/,/^}/p' internal/economy/agent_crypto_sends.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?CryptoSendRequest\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the request's keys are read from the struct (BOUNDED at its closing brace) and the assertion from the signed decoder's own struct (BOUNDED at the decoder line), in ONE comparison, so a missing anchor yields a set that fails it; one clause says the decoder still embeds the request struct, and two that the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main ca3f3ad before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/crypto-sends/{sendID}/approve] apps/bff/crypto_sends.go sends {test_amount_minor} when the owner sends a test amount first to a new address, and {assertion} with the owner's passkey over …/approve/challenge (which is sent the same test_amount_minor and never an assertion), and no body when they approve it all unsigned (B48.36 and B48.50, for Lens B48.9 and B48.49); a renamed test_amount_minor is SILENT: Lens reads it as 0 and sends the whole amount the owner wanted to test first; a renamed assertion is loud: 403 once the workspace has a passkey" \
    "talyvor-lens cmd/lens/agent_crypto_sends_handler.go" \
    "[ \"\$(grep -A6 -F 'answerBody := func(w http.ResponseWriter, req *http.Request) (testMinor int64, a *passkey.Assertion, ok bool) {' cmd/lens/agent_crypto_sends_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion test_amount_minor\" ] && [ \"\$(grep -cF 'testMinor, a, ok := answerBody(w, req)' cmd/lens/agent_crypto_sends_handler.go)\" = 1 ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; the second clause says the approve and decline routes still decode through that one closure. Run against lens main ca3f3ad before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/crypto-batches] apps/bff/crypto_sends.go sends {network, token, lines: [{to, amount_minor}]} with the browser's Idempotency-Key header for the batch's challenge (…/crypto-batches/challenge), and the same with the owner's passkey {assertion} for the batch itself, when the owner pays several addresses at once from an agent's crypto wallet (B48.57, for Lens B48.13); every key is loud: Lens refuses a network it does not serve and a token that is not USDC with 400, fails alone a line whose address does not resolve or whose amount is not positive, and refuses a batch with no assertion with 403 once the workspace has a passkey" \
    "talyvor-lens cmd/lens/agent_crypto_sends_handler.go, internal/economy/agent_crypto_schedules.go" \
    "grep -qF 'batchBody := func(w http.ResponseWriter, req *http.Request) (economy.CryptoBatchRequest, *passkey.Assertion, bool) {' cmd/lens/agent_crypto_sends_handler.go && [ \"\$( { sed -n '/^type CryptoBatchRequest struct {/,/^}/p' internal/economy/agent_crypto_schedules.go; grep -A6 -F 'batchBody := func(w http.ResponseWriter, req *http.Request) (economy.CryptoBatchRequest, *passkey.Assertion, bool) {' cmd/lens/agent_crypto_sends_handler.go | sed '/NewDecoder/q'; } | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion lines network token\" ] && [ \"\$(sed -n '/^type CryptoBatchLine struct {/,/^}/p' internal/economy/agent_crypto_schedules.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_minor to\" ] && [ \"\$(sed -n '/^type CryptoBatchRequest struct {/,/^}/p' internal/economy/agent_crypto_schedules.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type CryptoBatchRequest struct {/,/^}/p' internal/economy/agent_crypto_schedules.go | grep -c 'json:')\" ] && [ \"\$(sed -n '/^type CryptoBatchLine struct {/,/^}/p' internal/economy/agent_crypto_schedules.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type CryptoBatchLine struct {/,/^}/p' internal/economy/agent_crypto_schedules.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?CryptoBatchRequest\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?CryptoBatchLine\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the batch's keys are read from its struct (BOUNDED at its closing brace) and the assertion from the decoder's own struct (BOUNDED at the decoder line), in ONE comparison, so a missing anchor yields a set that fails it; the second clause compares each line's keys (CryptoBatchLine, the BFF's cryptoBatchLine) the same way; the last four say both declarations are still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main ebcbe54 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/crypto-addresses] apps/bff/crypto_sends.go sends {name, address} when the owner saves an address to send to by its name (B48.50, for Lens B48.49); both keys are loud: Lens refuses an empty name or an address that is not 0x with 400" \
    "talyvor-lens cmd/lens/crypto_address_book_handler.go" \
    "[ \"\$(grep -F 'var in struct{ Name, Address string }' cmd/lens/crypto_address_book_handler.go | sed -E 's/.*struct\\{ (.*) string \\}.*/\\1/' | tr ',' '\\n' | tr -d ' \\t' | tr 'A-Z' 'a-z' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"address name\" ] && [ \"\$(grep -A1 -F 'var in struct{ Name, Address string }' cmd/lens/crypto_address_book_handler.go | grep -c 'json.NewDecoder(http.MaxBytesReader(w, req.Body, 2<<10)).Decode(&in)')\" = 1 ]   # in a talyvor-lens checkout; Lens decodes into an untagged struct, so its keys are its field names, which encoding/json matches without regard to case: read off the one declaration line, lowercased, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; the second clause says that line is still the decoder's target. Run against lens main ca3f3ad before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/wallet-moves/quote] apps/bff/agent_wallet_moves.go sends {route, amount_minor, currency, from_agent_id, payee_id, to_currency} when the owner tops up or cashes out an agent's crypto wallet (B48.47, for Lens B48.8); a renamed route, amount_minor or currency is loud (400), but a renamed from_agent_id quotes the move from the owner's own wallet instead of the agent they chose, and a renamed to_currency cashes out in Lens's default currency" \
    "talyvor-lens internal/economy/agent_wallet_moves.go" \
    "grep -qF 'type WalletMoveRequest struct {' internal/economy/agent_wallet_moves.go && [ \"\$(sed -n '/^type WalletMoveRequest struct {/,/^}/p' internal/economy/agent_wallet_moves.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_minor currency from_agent_id payee_id route to_currency\" ] && [ \"\$(sed -n '/^type WalletMoveRequest struct/,/^}/p' internal/economy/agent_wallet_moves.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type WalletMoveRequest struct/,/^}/p' internal/economy/agent_wallet_moves.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?WalletMoveRequest\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 9ef873d before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/wallet-moves/{moveID}/confirm] apps/bff/agent_wallet_moves.go sends {assertion} when the owner signs a cash-out or convert of an agent's crypto wallet with their passkey (B48.47, for Lens B48.42), and no body for a top-up; a renamed assertion is loud: Lens refuses the unsigned confirm with 403 once the workspace has a passkey" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A12 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/wallet-moves/{moveID}/confirm\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 9ef873d before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/fund-requests/{requestID}/approve] apps/bff/fund_requests.go sends {assertion} when the person signed in approves a fund request with their passkey over its challenge (B28.478, for Lens B50.67), and no body in a workspace with no key; a renamed assertion is loud: Lens refuses the unsigned approval with 403 once the workspace holds a key" \
    "talyvor-lens cmd/lens/agent_fund_requests_handler.go" \
    "[ \"\$(grep -A12 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/fund-requests/{requestID}/approve\", signedInOrRole(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_fund_requests_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 8f382c19 before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/crypto-requests] apps/bff/agent_wallet_moves.go sends {token, network, amount_minor, memo, expires_at, payer_address}, with the browser's Idempotency-Key header, when the owner asks to be paid into an agent's crypto wallet (B48.47 and B48.26, for Lens B48.10); a renamed token, network, amount_minor or expires_at is loud (400), but a renamed memo makes a request the payer sees with no words, and a renamed payer_address counts anyone's payment and asks no Talyvor owner to approve" \
    "talyvor-lens internal/economy/crypto_payment_requests.go" \
    "grep -qF 'type CryptoRequestIn struct {' internal/economy/crypto_payment_requests.go && [ \"\$(sed -n '/^type CryptoRequestIn struct {/,/^}/p' internal/economy/crypto_payment_requests.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_minor expires_at memo network payer_address token\" ] && [ \"\$(sed -n '/^type CryptoRequestIn struct/,/^}/p' internal/economy/crypto_payment_requests.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type CryptoRequestIn struct/,/^}/p' internal/economy/crypto_payment_requests.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?CryptoRequestIn\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 9ef873d before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/crypto-requests/{requestID}/overpayment] apps/bff/agent_wallet_moves.go sends {decision} when the owner presses Refund or Keep on an overpaid request to be paid (B48.26, for Lens B48.10); a renamed decision is loud: Lens answers 400 when it is neither refund nor keep" \
    "talyvor-lens cmd/lens/crypto_requests_handler.go" \
    "[ \"\$(grep -A12 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/crypto-requests/{requestID}/overpayment\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/crypto_requests_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"decision\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main before this merge: it settles."

cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/spend-permission/prepare] apps/bff/agent_spend_permission.go sends {tokens, allowed, blocked, expires} when the owner changes an agent's Limits and permissions or freezes it (B48.48, for Lens B48.3); a renamed tokens is silent and makes every change a freeze, a renamed allowed or blocked signs a permission without the counterparties the owner chose, and a renamed expires is loud (400: a permission ends after it is signed)" \
    "talyvor-lens internal/money/smartaccount/permission.go" \
    "grep -qF 'type Permission struct {' internal/money/smartaccount/permission.go && [ \"\$(sed -n '/^type Permission struct {/,/^}/p' internal/money/smartaccount/permission.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"allowed blocked expires tokens\" ] && [ \"\$(sed -n '/^type Permission struct/,/^}/p' internal/money/smartaccount/permission.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Permission struct/,/^}/p' internal/money/smartaccount/permission.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?Permission\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/money/smartaccount | wc -l | tr -d ' ')\" = 0 ] && grep -qF 'type TokenLimit struct {' internal/money/smartaccount/permission.go && [ \"\$(sed -n '/^type TokenLimit struct {/,/^}/p' internal/money/smartaccount/permission.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"allowance per_payment period token\" ] && [ \"\$(sed -n '/^type TokenLimit struct/,/^}/p' internal/money/smartaccount/permission.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type TokenLimit struct/,/^}/p' internal/money/smartaccount/permission.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?TokenLimit\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/money/smartaccount | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; each window is BOUNDED at its struct's closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses per struct say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 5c471a3 before this merge: it settles."

cannot "[PUT /v1/workspaces/{wsID}/agents/{agentID}/spend-permission] apps/bff/agent_spend_permission.go sends {canonical, assertion} when the owner signs an agent's changed Limits and permissions, or its freeze, with the passkey that owns its account (B48.48, for Lens B48.3); both renames are loud: Lens answers 400 without the canonical JSON and refuses an unsigned one" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A6 -F 'r.Put(\"/v1/workspaces/{wsID}/agents/{agentID}/spend-permission\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion canonical\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 5c471a3 before this merge: it settles."

cannot "[POST /v1/money/accounts/{id}/test-money] apps/bff/money_wallets.go sends {amount_minor, idempotency_key} when the owner tops up one of the company's accounts on Wallets (B59.52, for Lens B17.255); Lens refuses a top up with no positive amount with 400, so that rename is loud, but a renamed idempotency_key lets a retried top up add the money twice" \
    "talyvor-lens cmd/lens/money_accounts_handler.go" \
    "[ \"\$(grep -A12 -F 'r.Post(\"/v1/money/accounts/{id}/test-money\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_minor idempotency_key\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main d36383d before this merge: it settles."

cannot "[POST /v1/money/people/find] apps/bff/money_people.go sends {to} when the owner looks a person up by their Talyvor name, phone number or email on Pay (B61.33, for Lens B61.32); Lens refuses an empty to with 400, so a rename is loud" \
    "talyvor-lens cmd/lens/people_handler.go" \
    "[ \"\$(grep -A12 -F 'r.Post(\"/v1/money/people/find\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/people_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"to\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 2f43958 before this merge: it settles."

cannot "[POST /v1/money/people/pay] apps/bff/money_people.go sends {to, amount_minor, currency, account_id, note, idempotency_key, assertion} when the owner pays a person on Pay, and the same payment without assertion for its /challenge (B61.33, for Lens B61.32); Lens refuses a payment with no to, no positive amount, no currency it knows or no key with 400, and the first payment to a person unsigned with 403, so those renames are loud; but a renamed account_id pays from the first of the account's own accounts in the currency SILENTLY, and a renamed note reaches the person blank; funding is never sent (Lens takes test)" \
    "talyvor-lens cmd/lens/people_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/people/pay\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/people_handler.go && grep -qF 'var in personPaymentBody' cmd/lens/people_handler.go && [ \"\$(sed -n '/^type personPaymentBody struct {/,/^}/p' cmd/lens/people_handler.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"account_id amount_minor assertion currency funding idempotency_key note to\" ] && [ \"\$(sed -n '/^type personPaymentBody struct/,/^}/p' cmd/lens/people_handler.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type personPaymentBody struct/,/^}/p' cmd/lens/people_handler.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?personPaymentBody\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' cmd/lens | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode personPaymentBody, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). The challenge route decodes the same struct. Run against lens main 2f43958 before this merge: it settles."

cannot "[POST /v1/rooms/{roomID}/pot/add] apps/bff/room_pot.go sends {amount_minor, currency, account_id, note, idempotency_key, assertion} when a member adds to a group's pot on its Room's page, and the same add without assertion for its /challenge (B68.45, for Lens B68.41); it decodes pay-a-person's personPaymentBody, so Lens refuses no positive amount or no key with 400 and an unsigned add once the account has a passkey with 403, and those renames are loud; but a renamed account_id adds from the first of the account's own accounts in the currency SILENTLY; to is never sent (Lens names the pot's owner) and funding never (Lens takes test)" \
    "talyvor-lens cmd/lens/room_pots_handler.go" \
    "grep -qF 'money.Post(\"/v1/rooms/{roomID}/pot/add\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/room_pots_handler.go && grep -qF 'var in personPaymentBody' cmd/lens/room_pots_handler.go && [ \"\$(sed -n '/^type personPaymentBody struct {/,/^}/p' cmd/lens/people_handler.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"account_id amount_minor assertion currency funding idempotency_key note to\" ] && [ \"\$(sed -n '/^type personPaymentBody struct/,/^}/p' cmd/lens/people_handler.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type personPaymentBody struct/,/^}/p' cmd/lens/people_handler.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?personPaymentBody\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' cmd/lens | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the add and its challenge (addBody) must decode pay-a-person's personPaymentBody, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set, which fails this comparison; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 4be7f6d before this merge: it settles."

cannot "[POST /v1/rooms/{roomID}/pot/pay] apps/bff/room_pot.go sends {to, amount_minor, currency, note, idempotency_key} when a member the owner lets spend pays a person from a group's pot on the phone (B68.99, for Lens B68.41); it decodes pay-a-person's personPaymentBody, so Lens refuses no payee, no positive amount or no key with 400, and a currency the pot does not hold with 400, and those renames are loud; a renamed note pays SILENTLY without its note; account_id is never sent (Lens pays from the room's wallet and clears it), assertion never (Lens decides who may spend under the wallet's rules and approvals) and funding never (Lens takes test)" \
    "talyvor-lens cmd/lens/room_pots_handler.go" \
    "grep -qF 'money.Post(\"/v1/rooms/{roomID}/pot/pay\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/room_pots_handler.go && sed -n '/pot\/pay\", func/,/NewDecoder/p' cmd/lens/room_pots_handler.go | grep -qF 'var in personPaymentBody' && [ \"\$(sed -n '/^type personPaymentBody struct {/,/^}/p' cmd/lens/people_handler.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"account_id amount_minor assertion currency funding idempotency_key note to\" ] && [ \"\$(sed -n '/^type personPaymentBody struct/,/^}/p' cmd/lens/people_handler.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type personPaymentBody struct/,/^}/p' cmd/lens/people_handler.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?personPaymentBody\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' cmd/lens | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the pay route's window, from its mount line down to its decode, must decode pay-a-person's personPaymentBody, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set, which fails this comparison; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main b2ef125 before this merge: it settles."

cannot "[POST /v1/rooms/{roomID}/pot/return] apps/bff/room_pot.go sends {close} when the pot's owner returns it on its Room's page (B68.45, for Lens B68.41), its key as the Idempotency-Key header, which Lens takes over the body's idempotency_key; a renamed close returns without closing SILENTLY, which today's page never asks for (it sends close false)" \
    "talyvor-lens cmd/lens/room_pots_handler.go" \
    "grep -qF 'money.Post(\"/v1/rooms/{roomID}/pot/return\", roomActorOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/room_pots_handler.go && [ \"\$(sed -n '/pot\/return\", roomActorOnly/,/NewDecoder/p' cmd/lens/room_pots_handler.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"close idempotency_key\" ] && [ \"\$(sed -n '/pot\/return\", roomActorOnly/,/NewDecoder/p' cmd/lens/room_pots_handler.go | grep -cE '^[[:space:]]+[A-Z][A-Za-z]+[[:space:]]')\" = 2 ]   # in a talyvor-lens checkout; the return's anonymous struct is read from its mount line down to its decode, so a missing anchor yields the EMPTY set, which fails this comparison; and the window holds exactly its two fields, so a third, untagged one fails. Run against lens main 4be7f6d before this merge: it settles."

cannot "[POST /v1/chat/groups/{groupID}/gifts] apps/bff/chat_gift_drops.go sends {total_minor, currency, shares, expires_at, account_id, note, idempotency_key, assertion} when a person drops a gift in a group on the phone, and the same drop without assertion for its /challenge (B68.101, for Lens B68.42); both decode economy.GiftDropDraft embedded with the assertion, so Lens refuses a currency it does not know, no positive total, no shares, an expiry outside 24 hours or no key with 400 and an unsigned drop with 403, and those renames are loud; but a renamed account_id drops from the company's account in the currency SILENTLY, and a renamed note reaches the group blank; funding is never sent (Lens takes test)" \
    "talyvor-lens cmd/lens/chat_gift_drops_handler.go" \
    "grep -qF 'money.Post(\"/v1/chat/groups/{groupID}/gifts\", chatPerson(func(w http.ResponseWriter, req *http.Request, ws, user string) {' cmd/lens/chat_gift_drops_handler.go && [ \"\$({ sed -n '/^	type dropBody struct {/,/^	}/p' cmd/lens/chat_gift_drops_handler.go; sed -n '/^type GiftDropDraft struct {/,/^}/p' internal/economy/gift_drops.go; } | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"account_id assertion currency expires_at funding idempotency_key note shares total_minor\" ] && [ \"\$(sed -n '/^	type dropBody struct {/,/^	}/p' cmd/lens/chat_gift_drops_handler.go | sed 1d | grep -cE '^[[:space:]]+[A-Za-z_]')\" = 2 ] && sed -n '/^	type dropBody struct {/,/^	}/p' cmd/lens/chat_gift_drops_handler.go | grep -qE '^[[:space:]]+economy\.GiftDropDraft\$' && [ \"\$(sed -n '/^type GiftDropDraft struct/,/^}/p' internal/economy/gift_drops.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type GiftDropDraft struct/,/^}/p' internal/economy/gift_drops.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?dropBody\\) (Marshal|Unmarshal)JSON\\(|func \\([A-Za-z_]+ \\*?GiftDropDraft\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' cmd/lens internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the drop and its challenge decode dropBody, which must be exactly economy.GiftDropDraft embedded and the assertion, so their tags together are the wire; each window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set, which fails this comparison; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main b2ef125 before this merge: it settles."

cannot "[POST /v1/money/accounts/{id}/funding] apps/bff/money_wallets.go sends {direction, amount_minor, idempotency_key} when the owner gives an agent money from the company's account or takes it back, on the agent's page and on Wallets (B61.84, for Lens B61.66); Lens refuses a move with no direction it knows, no positive amount or no key with 400, so those renames are loud; funding is never sent (Lens takes test), and a renamed idempotency_key would be refused rather than move twice" \
    "talyvor-lens cmd/lens/money_accounts_handler.go" \
    "[ \"\$(grep -A14 -F 'r.Post(\"/v1/money/accounts/{id}/funding\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_minor direction funding idempotency_key\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main ad60aa8 before this merge: it settles."

cannot "[POST /v1/money/sandbox-agent] apps/bff/money_wallets.go sends {currency, amount_minor, idempotency_key} when the owner presses Sandbox agent on /agents (B28.75, for Lens B28.345); Lens refuses a currency it does not open, no positive amount or no key with 400, so those renames are loud; funding is never sent (Lens moves Sandbox money only), and a renamed idempotency_key would be refused rather than make a second agent" \
    "talyvor-lens cmd/lens/money_accounts_handler.go" \
    "[ \"\$(grep -A18 -F 'r.Post(\"/v1/money/sandbox-agent\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_minor currency idempotency_key\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 0b14b3a before this merge: it settles."

cannot "[POST /v1/money/accounts/{id}/withdraw] apps/bff/money_wallets.go sends {payee_id, amount_minor, assertion} with the browser's Idempotency-Key header when the owner withdraws a company account to their own bank on Wallets, and the same withdrawal without assertion for its /challenge (B59.52, for Lens B59.51); Lens refuses a withdrawal to no payee of the owner's own or with no positive amount with 409 or 400, and an unsigned one with 403 once the workspace has a key, so those renames are loud; account_id is the path's, funding is never sent (Lens takes test), and idempotency_key goes up as the header, which Lens reads over the body's" \
    "talyvor-lens cmd/lens/money_wallets_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/accounts/{id}/withdraw\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_wallets_handler.go && grep -qF 'economy.Withdrawal' cmd/lens/money_wallets_handler.go && grep -qF 'req.Header.Get(\"Idempotency-Key\")' cmd/lens/money_wallets_handler.go && grep -qE 'Assertion +[*]passkey[.]Assertion +.json:\"assertion\"' cmd/lens/money_wallets_handler.go && [ \"\$( { sed -n '/^type Withdrawal struct {/,/^}/p' internal/economy/money_wallets.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//'; echo assertion; } | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"account_id amount_minor assertion funding idempotency_key payee_id\" ] && [ \"\$(sed -n '/^type Withdrawal struct/,/^}/p' internal/economy/money_wallets.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Withdrawal struct/,/^}/p' internal/economy/money_wallets.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?Withdrawal\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.Withdrawal beside its assertion, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main d36383d before this merge: it settles."

cannot "[POST /v1/money/convert/quote] apps/bff/money_wallets.go sends {sell_currency, buy_currency, sell_minor} when the owner asks to convert between the fiat and stablecoin sides on Wallets (B59.52, for Lens B59.51); Lens refuses a quote with no positive amount or a pair that is not one currency and USDC with 400, so every rename is loud; funding is never sent (Lens takes test), and the rest of economy.Conversion is the quote Lens answers, which the handler does not read from the body" \
    "talyvor-lens cmd/lens/money_wallets_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/convert/quote\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_wallets_handler.go && grep -qF 'var in economy.Conversion' cmd/lens/money_wallets_handler.go && [ \"\$(sed -n '/^type Conversion struct {/,/^}/p' internal/economy/money_conversions.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"agent_id buy_currency buy_minor converted_at created_at entry_id expires_at from_account_id funding id idempotency_key margin_bps margin_minor partner rate reference_rate sell_currency sell_minor status to_account_id value_ulxc workspace_id\" ] && [ \"\$(sed -n '/^type Conversion struct/,/^}/p' internal/economy/money_conversions.go | grep -vE '^[[:space:]]+[a-z]' | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type Conversion struct/,/^}/p' internal/economy/money_conversions.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?Conversion\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the window is BOUNDED at the struct's closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON); the field count drops unexported field lines first, because Conversion keeps an unexported partnerRef that never reaches the wire; an untagged exported or embedded field is still counted. Run against lens main d36383d before this merge: it settles."

cannot "[POST /v1/money/convert] apps/bff/money_wallets.go sends {quote_id, assertion} with the browser's Idempotency-Key header when the owner converts at a quote on Wallets, and {quote_id} alone for its /challenge (B59.52, for Lens B59.51); Lens refuses a conversion with no quote_id with 400 and an unsigned one with 403 once the workspace has a key, so those renames are loud; idempotency_key goes up as the header, which Lens reads over the body's" \
    "talyvor-lens cmd/lens/money_wallets_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/convert\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_wallets_handler.go && grep -qF 'key = req.Header.Get(\"Idempotency-Key\")' cmd/lens/money_wallets_handler.go && [ \"\$(grep -A8 -F 'conversion := func(w http.ResponseWriter, req *http.Request)' cmd/lens/money_wallets_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion idempotency_key quote_id\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main d36383d before this merge: it settles."

cannot "[POST /v1/money/payment-requests] apps/bff/mcp.go sends {client, items} when an assistant connected to /mcp prepares a payment, a batch or a marketplace purchase for the person to approve (B40.7, for Lens B40.3), and apps/bff/chat_voice.go sends the same two keys when Chat prepares a payment the person asked for in words (B40.12); Lens decodes with DisallowUnknownFields and refuses a request with no client or no items with 400, so a rename is loud — but a client renamed upstream would judge the request as the key that calls, not as mcp:<client id>, against the person's permission mandates" \
    "talyvor-lens cmd/lens/payment_requests_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/payment-requests\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/payment_requests_handler.go && grep -qF 'var in economy.PaymentRequestIn' cmd/lens/payment_requests_handler.go && [ \"\$(grep -A8 -F 'type PaymentRequestIn struct {' internal/economy/payment_requests.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"agent_id client items\" ] && [ \"\$(sed -n '/^type PaymentRequestIn struct/,/^}/p' internal/economy/payment_requests.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type PaymentRequestIn struct/,/^}/p' internal/economy/payment_requests.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?PaymentRequestIn\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.PaymentRequestIn, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). agent_id is bound and never sent: the handler overwrites it with the calling key's agent. Run against lens main 22361f0 before this merge: it settles."
cannot "[POST /v1/money/permission-mandates/prepare] apps/bff/mcp_drafts.go sends {principal, clients, scope, limits, requires_approval_above, new_payee, expires_at} when an assistant connected to /mcp drafts a permission mandate, and again when the person signs it on the Pay screen (B40.35, for Lens B40.2); Lens refuses terms with no client, no scope, no currency or no new-payee policy with 400, so those renames are loud — but a renamed clients upstream would let the person sign a mandate that names no assistant the BFF pinned" \
    "talyvor-lens cmd/lens/permission_mandates_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/permission-mandates/prepare\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/permission_mandates_handler.go && grep -qF 'var t economy.PermissionMandateTerms' cmd/lens/permission_mandates_handler.go && [ \"\$(sed -n '/^type PermissionMandateTerms struct/,/^}/p' internal/economy/permission_mandates.go | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"agent_id clients expires_at id limits new_payee principal requires_approval_above scope valid_from version workspace_id\" ] && [ \"\$(sed -n '/^type PermissionMandateTerms struct/,/^}/p' internal/economy/permission_mandates.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type PermissionMandateTerms struct/,/^}/p' internal/economy/permission_mandates.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?PermissionMandateTerms\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.PermissionMandateTerms, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. agent_id, id, valid_from, version and workspace_id are bound and never sent: Lens sets all but agent_id itself, and an assistant's mandate names no agent. Run against lens main 22361f0 before this merge: it settles."

cannot "[POST /v1/money/permission-mandates] apps/bff/mcp_drafts.go sends {canonical, assertion} when the person signs an assistant's drafted mandate with a passkey on the Pay screen (B40.35, for Lens B40.2); Lens refuses a body with no canonical with 400 and a missing assertion fails the passkey check, so the rename is loud" \
    "talyvor-lens cmd/lens/permission_mandates_handler.go" \
    "[ \"\$(grep -A9 -F 'r.Post(\"/v1/money/permission-mandates\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/permission_mandates_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion canonical\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 22361f0 before this merge: it settles."

cannot "[POST /v1/money/payment-requests/{id}/approval] apps/bff/money_requests.go sends {positions, reason} when the person approves only the payments still ticked on the approval screen (B40.9, for Lens B40.5), with the reason for paying a flagged duplicate or changed bank details (B41.3, for Lens B41.103) — Lens refuses such an item without one, so a renamed reason is loud; Lens reads no positions as every item needing approval, so a renamed positions upstream would SILENTLY sign for the unticked payments too — the screen refuses to sign a statement that names any payment not ticked, which is what makes it loud" \
    "talyvor-lens cmd/lens/payment_requests_handler.go" \
    "[ \"\$(grep -A9 -F 'r.Post(\"/v1/money/payment-requests/{id}/approval\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/payment_requests_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"positions reason\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main eefde4e before this merge: it settles."

cannot "[POST /v1/money/payment-requests/{id}/approve] apps/bff/money_requests.go sends {statement, assertion} when the person approves a prepared request with a passkey on the approval screen (B40.9, for Lens B40.5); Lens refuses a body with no statement with 400 and a missing assertion fails the passkey check, so the rename is loud" \
    "talyvor-lens cmd/lens/payment_requests_handler.go" \
    "[ \"\$(grep -A9 -F 'r.Post(\"/v1/money/payment-requests/{id}/approve\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/payment_requests_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion statement\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 8b3d972 before this merge: it settles."

cannot "[POST /v1/money/bills/pay] apps/bff/money_bills.go sends {client, bill_ids} when the person pays the bills they ticked on the Pay screen (B41.2, for Lens B41.102); Lens decodes with DisallowUnknownFields, so a renamed key is refused 400 rather than read as no bills, and the rename is loud" \
    "talyvor-lens cmd/lens/money_bills_handler.go" \
    "[ \"\$(grep -A9 -F 'r.Post(\"/v1/money/bills/pay\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_bills_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"bill_ids client\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 6d3a4ab before this merge: it settles."

cannot "[POST /v1/auth/connect-token] apps/bff/mcp_agents.go sends {workspace_id, user_id, client_id, agent_id, scopes} on LENS_CONNECT_MINT_KEY when an assistant pays from an agent over /mcp (B52.6, for Lens B52.4); Lens refuses a body with no workspace_id, user_id or agent_id 400 and a token with no client or scope 400, so every rename is loud and nothing is paid" \
    "talyvor-lens cmd/lens/connect_token_handler.go" \
    "[ \"\$(grep -A16 -F 'func newConnectTokenMintHandler(authManager *auth.Manager, agents connectAgents) http.HandlerFunc {' cmd/lens/connect_token_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"agent_id client_id scopes user_id workspace_id\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 3b0064e before this merge: it settles."

cannot "[POST /v1/auth/connect-revocations] apps/bff/connect_revocations.go sends {user_id, client_id} on LENS_CONNECT_MINT_KEY when a person disconnects an assistant, or signs out everywhere with no client_id (B54.21, for Lens B54.13); Lens refuses a body with no user_id with 400, so that rename is loud and the revocation stays owed, but a renamed client_id reads as every assistant of the person's, which ends more than was asked rather than less" \
    "talyvor-lens cmd/lens/connect_revocation_handler.go" \
    "[ \"\$(grep -A12 -F 'func newConnectRevocationHandler(authManager *auth.Manager, store connectRevoker) http.HandlerFunc {' cmd/lens/connect_revocation_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"client_id user_id\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 06e2b009 before this merge: it settles."

cannot "[POST /v1/account/delete] apps/bff/account_delete.go sends {identity} on LENS_PROVISION_SECRET when a person deletes their account in Settings (B52.38, Lens B52.37); a renamed identity arrives EMPTY and Lens refuses 400 — loud, but nothing is deleted and no connection ends" \
    "talyvor-lens cmd/lens/account_delete_handler.go" \
    "[ \"\$(grep -A12 -F 'func newAccountDeleteHandler(secret string, d accountDeleteDeps) http.HandlerFunc {' cmd/lens/account_delete_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"identity\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main f08e5d0 before this merge: it settles."

cannot "[POST /v1/money/devices] apps/bff/money_devices.go sends {platform, name, public_key, challenge, signature, attestation, assertion} when the phone app registers its device key (B40.31, for Lens B40.4), the assertion an existing key's signature once the workspace has one (B50.22, for Lens B50.20); Lens refuses a body with no platform, no challenge or an undecodable key or attestation with 400, so those renames are loud — but a renamed name registers the key unnamed and a renamed signature fails the key's proof, which reads as a bad phone rather than a wrong key" \
    "talyvor-lens cmd/lens/device_keys_handler.go" \
    "[ \"\$(grep -A16 -F 'r.Post(\"/v1/money/devices\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/device_keys_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion attestation challenge name platform public_key signature\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set, which fails this comparison. Run against lens main a31ee2bd before this merge: it settles."
cannot "[POST /v1/money/devices/{id}/push-token] apps/bff/money_devices.go sends {push_token} when the phone app gives its device key an APNs or FCM token, or \"\" to remove it (B40.31, for Lens B40.15); Lens refuses a body with no push_token with 400, so the rename is loud" \
    "talyvor-lens cmd/lens/device_keys_handler.go" \
    "[ \"\$(grep -A10 -F 'r.Post(\"/v1/money/devices/{id}/push-token\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/device_keys_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"push_token\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set, which fails this comparison. Run against lens main 7845862 before this merge: it settles."
cannot "[POST /v1/money/lockdown] apps/bff/money_lockdown.go sends {device_ids, passkey_ids, reason} when a person locks out a lost phone on Approvals and devices (B28.68, for Lens B41.116); every key is optional and Lens locks out EVERY key when none is named, so a renamed device_ids is silent and locks out the workspace's other keys too" \
    "talyvor-lens cmd/lens/lockdown_handler.go" \
    "[ \"\$(grep -A10 -F 'r.Post(\"/v1/money/lockdown\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/lockdown_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"device_ids passkey_ids reason\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set, which fails this comparison. Run against lens main c4318a64 before this merge: it settles."

cannot "[PUT /v1/money/assistant-limits] apps/bff/money_assistant_limits.go sends {client, currency, per_day_minor} when the owner sets an assistant's daily limit on Keys (B41.14, for Lens B41.114); per_day_minor 0 removes the cap, so a renamed per_day_minor is silent and lifts the cap it meant to set" \
    "talyvor-lens cmd/lens/payment_requests_handler.go" \
    "[ \"\$(grep -A10 -F 'r.Put(\"/v1/money/assistant-limits\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/payment_requests_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"client currency per_day_minor\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set, which fails this comparison. Run against lens main ec677480 before this merge: it settles."

cannot "[PUT /v1/money/payout-details] apps/bff/money_earnings.go sends {asset, holder, iban, bic, network, address, country} when a workspace saves where it is paid on Payout details (B55.28, for Lens B46.11); Lens refuses details with no holder, no IBAN for USD, GBP or EUR, or no Base address for USDC with 400, so those renames are loud, but a renamed country reaches the holder's verification empty silently" \
    "talyvor-lens cmd/lens/money_earnings_handler.go" \
    "grep -qF 'r.Put(\"/v1/money/payout-details\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_earnings_handler.go && grep -qF 'var d economy.PayoutDetails' cmd/lens/money_earnings_handler.go && [ \"\$(grep -A14 -F 'type PayoutDetails struct {' internal/economy/money_earnings_payouts.go | sed '/^}/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"address asset bic country holder iban network partner status updated_at workspace_id\" ] && [ \"\$(sed -n '/^type PayoutDetails struct/,/^}/p' internal/economy/money_earnings_payouts.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(( \$(sed -n '/^type PayoutDetails struct/,/^}/p' internal/economy/money_earnings_payouts.go | grep -c 'json:') + 1 ))\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?PayoutDetails\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the route must decode economy.PayoutDetails, and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set, which fails this comparison; the declaration holds exactly ONE untagged field line, the unexported kycRef that never reaches the wire, so a second one fails, and no custom (Un)MarshalJSON may reshape it. Run against lens main 1f98805 before this merge: it settles."

cannot "[POST /v1/rooms/{roomID}/payouts] apps/bff/money_earnings.go sends {amount_minor, currency, shares, assertion} when a room's owner pays its members by its terms in Room settings (B55.28, for Lens B46.11; B68.70: the assertion is the owner's passkey signature over the payout's challenge, Lens B68.69); Lens refuses no amount or currency with 400, and shares that do not sum to 10000 when the owner decides, so the renames are loud" \
    "talyvor-lens cmd/lens/money_earnings_handler.go" \
    "grep -qF 'r.Post(\"/v1/rooms/{roomID}/payouts\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_earnings_handler.go && grep -A10 -F 'split := func(w http.ResponseWriter, req *http.Request)' cmd/lens/money_earnings_handler.go | sed '/NewDecoder/q' | grep -qE '^[[:space:]]+rooms\\.SplitPayout\$' && [ \"\$( (grep -A5 -F 'type SplitPayout struct {' internal/rooms/payouts.go | sed '/^}/q'; grep -A10 -F 'split := func(w http.ResponseWriter, req *http.Request)' cmd/lens/money_earnings_handler.go | sed '/NewDecoder/q') | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"amount_minor assertion currency shares\" ] && [ \"\$(sed -n '/^type SplitPayout struct/,/^}/p' internal/rooms/payouts.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type SplitPayout struct/,/^}/p' internal/rooms/payouts.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?SplitPayout\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/rooms | wc -l | tr -d ' ')\" = 0 ]   # in a talyvor-lens checkout; the payout and its challenge must decode rooms.SplitPayout embedded beside the passkey assertion (B68.70, for Lens B68.69), and the struct's window is BOUNDED at its closing brace, so a missing anchor yields the EMPTY set, which fails this comparison; and two clauses say the declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 5901d4e before this merge: it settles."

cannot "[POST /v1/audio/speech] apps/bff/chat_voice.go sends {input} when Chat reads an answer aloud to a question that was said (B40.12, for Lens B40.10); model, voice and response_format are left to Lens's defaults, so a renamed input upstream would answer every spoken question with an error, not a wrong voice" \
    "talyvor-lens internal/proxy/speech.go" \
    "[ \"\$(grep -A12 -F 'func (p *Proxy) HandleSpeech(' internal/proxy/speech.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"input model response_format voice\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set, which fails this comparison. Run against lens main a4d1882 before this merge: it settles."


cannot "[POST /v1/money/mandates] apps/bff/money_pay.go sends {grant: {account_id, payee_workspace_id, payee_business_id, payee_id, payee_name, max_per_pull_minor, max_per_month_minor, expires_at}, assertion} when the owner grants a mandate on an agent's account on the Pay screen (B30.96, B55.56, for Lens B30.19 and B55.24), and POST /v1/money/mandates/challenge sends {grant} or {mandate_id}; Lens refuses a grant naming neither or both payees, an outside business without its saved payee, or no positive maximums with 400, so those renames are loud, but a renamed grant is read as the flat grant beside it SILENTLY (every field zero, refused 400 only by luck), a renamed assertion is a 403 for every owner with a key, a renamed payee_name is read from the payee SILENTLY and a renamed expires_at is a mandate already expired" \
    "talyvor-lens cmd/lens/money_mandates_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/mandates\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_mandates_handler.go && [ \"\$(sed -n '/^type MandateGrant struct/,/^}/p' internal/economy/money_mandates.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type MandateGrant struct/,/^}/p' internal/economy/money_mandates.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?MandateGrant\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ] && sed -n '/type grantBody struct {/,/^[[:space:]]}/p' cmd/lens/money_mandates_handler.go | grep -qE '^[[:space:]]+economy\.MandateGrant\$' && [ \"\$( { sed -n '/type grantBody struct {/,/^[[:space:]]}/p' cmd/lens/money_mandates_handler.go; sed -n '/^type MandateGrant struct/,/^}/p' internal/economy/money_mandates.go; } | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"account_id assertion expires_at grant mandate_id max_per_month_minor max_per_pull_minor payee_business_id payee_id payee_name payee_workspace_id\" ]   # in a talyvor-lens checkout; the route decodes grantBody, economy.MandateGrant embedded beside grant, mandate_id and assertion, and both structs' windows are BOUNDED at their closing brace, so a missing anchor yields a SHORT set — which fails this comparison rather than passing it; and two clauses say MandateGrant's declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). Run against lens main 95ef84f before this merge: it settles."
cannot "[POST /v1/money/mandates/challenge] apps/bff/money_pay.go sends {grant} or {mandate_id} when the owner asks for the challenge a mandate grant, or an approval of an agent's requested mandate, is signed over on the Pay screen (B55.56, for Lens B55.24); a renamed grant is a challenge over an empty grant and a renamed mandate_id is too, so the signature that follows is refused 403 and nothing is granted or approved: the rename is loud" \
    "talyvor-lens cmd/lens/money_mandates_handler.go" \
    "grep -qF 'r.Post(\"/v1/money/mandates/challenge\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_mandates_handler.go && [ \"\$(sed -n '/^type MandateGrant struct/,/^}/p' internal/economy/money_mandates.go | grep -cE '^[[:space:]]+[A-Za-z_]')\" = \"\$(sed -n '/^type MandateGrant struct/,/^}/p' internal/economy/money_mandates.go | grep -c 'json:')\" ] && [ \"\$(grep -rlE 'func \\([A-Za-z_]+ \\*?MandateGrant\\) (Marshal|Unmarshal)JSON\\(' --include='*.go' internal/economy | wc -l | tr -d ' ')\" = 0 ] && grep -A3 -F 'r.Post(\"/v1/money/mandates/challenge\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_mandates_handler.go | grep -qF 'var in grantBody' && [ \"\$( { sed -n '/type grantBody struct {/,/^[[:space:]]}/p' cmd/lens/money_mandates_handler.go; sed -n '/^type MandateGrant struct/,/^}/p' internal/economy/money_mandates.go; } | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"account_id assertion expires_at grant mandate_id max_per_month_minor max_per_pull_minor payee_business_id payee_id payee_name payee_workspace_id\" ]   # in a talyvor-lens checkout; the route must decode grantBody, and both structs' windows are BOUNDED at their closing brace, so a missing anchor yields a SHORT set — which fails this comparison rather than passing it; and two clauses say MandateGrant's declaration is still the wire (no untagged or embedded field, no custom (Un)MarshalJSON). grantBody is declared inside the handler, so no method can attach to it, and its one embedded field is economy.MandateGrant. Run against lens main 95ef84f before this merge: it settles."
cannot "[POST /v1/money/mandates/{id}/approve] apps/bff/money_pay.go sends {assertion} when the owner approves an agent's requested mandate on the Pay screen (B55.56, for Lens B55.24); Lens refuses an approval with no assertion with 403 once the workspace has a passkey or device key and the mandate stays requested, so the rename is loud" \
    "talyvor-lens cmd/lens/money_mandates_handler.go" \
    "[ \"\$(grep -A9 -F 'r.Post(\"/v1/money/mandates/{id}/approve\", func(w http.ResponseWriter, req *http.Request) {' cmd/lens/money_mandates_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 95ef84f before this merge: it settles."
cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/rules/proposals/{proposalID}/approve] apps/bff/limit_requests.go sends {assertion} when a person approves an agent's request for a higher daily limit on Approvals (B28.44, for Lens B28.319), the assertion a passkey's signature over the request's own challenge; Lens refuses an approval with no readable assertion with 403 once the workspace has a passkey or device key and the request stays pending, so the rename is loud" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A9 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/rules/proposals/{proposalID}/approve\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"assertion\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main a205aebb before this merge: it settles."
cannot "[POST /v1/workspaces/{wsID}/agents/{agentID}/rules/proposals] apps/bff/mcp_agents.go sends {rules} when a connected assistant raises an agent's limit with set_agent_limits (B52.42, for Lens B52.41): the agent's rules in force, lowered as asked, with the raise; Lens decodes the body with DisallowUnknownFields and refuses a body with no rules 400, so a rename is loud and nothing is filed" \
    "talyvor-lens cmd/lens/agent_accounts_handler.go" \
    "[ \"\$(grep -A9 -F 'r.Post(\"/v1/workspaces/{wsID}/agents/{agentID}/rules/proposals\", ownerOnly(func(w http.ResponseWriter, req *http.Request) {' cmd/lens/agent_accounts_handler.go | sed '/NewDecoder/q' | grep -oE 'json:\"[a-z_]+' | sed 's/json:\"//' | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = \"rules\" ]   # in a talyvor-lens checkout; the window is BOUNDED at the decoder line, and a missing anchor yields the EMPTY set — which fails this comparison rather than passing it. Run against lens main 6920c3d before this merge: it settles."

# ── THE METERED-SURFACE UPSTREAM COLUMN (W1.7.1, tab-p9r4) ───────────────────
# Both metered censuses carry an `upstream` field per surface — the call site in the other repo
# that makes that surface cost money — and both headers present it as holding the STALE
# direction: "an entry names the upstream call site that makes it metered. If a surface stops
# spending, its row must be DELETED rather than left passing."
#
# ⚠ THE ONLY ASSERTION ON THAT COLUMN IS `toMatch(/^internal\//)`, WHICH IS A SHAPE. Nothing
# asked either repo anything, and it showed: measured read-only at docs 48c8336 / track b2f282e,
# TWO of the nine pointers name a function that upstream does not declare — the Docs census wrote
# `Engine.Ask` where talyvor-docs declares `AskDocs`, and the Track census wrote `Engine.Triage`
# where talyvor-track declares `TriageIssue`. Both were wrong at the SHA each census pins, not
# drifted since. The line numbers, checked the same way, are all correct — they point at the
# `callAnthropicViaLens` CALL lines, which is what those tables' arrows say and is NOT the `func`
# line a first reading assumes.
#
# These two entries are what a deployer can run to settle the column. Both were verified by
# EXECUTING them against read-only `git archive` exports, and armed seven ways: every declared
# subject emptied AND deleted (3/3 pairs red), and six real premise moves red — including the two
# renames the suite currently mis-writes, which is the direct evidence these entries would have
# caught what a shape check could not.
cannot "the four Docs AI surfaces still bill under the tags their cards print, and the Ask engine is still declared under the name the census names (what makes areas/docs/meteredCostCensus.test.tsx's upstream column a fact rather than a shape)" \
    "talyvor-docs internal/ai/engine.go, internal/search/semantic.go" \
    "[ \"\$(grep -oE '\"docs-ai-(ask|summarize|title|translate)\"' internal/ai/engine.go | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = '\"docs-ai-ask\" \"docs-ai-summarize\" \"docs-ai-title\" \"docs-ai-translate\"' ] && [ \"\$(grep -cE '^func \\(e \\*Engine\\) (AskDocs|Summarize|Translate|SuggestTitle)\\(' internal/ai/engine.go)\" = 4 ] && [ \"\$(grep -c 'X-Talyvor-Feature\", \"docs-search\"' internal/search/semantic.go)\" = 1 ] && [ \"\$(grep -c 'func (s \*SemanticSearch) embed(' internal/search/semantic.go)\" = 1 ]   # in a talyvor-docs checkout. Extraction, not exit status: the tag SET is compared, so a fifth tag or a renamed one both red. Verified at 48c8336 — and both renames the suite currently mis-writes (Engine.Ask, Engine.Triage) red their half."

# B2.3 — the Docs editor's AI row (areas/docs/SelectionAI.tsx) prints four more tags than the
# entry above holds, and its census and population markers name four more engine functions.
# Verified at talyvor-docs 5994a3b by running the command in a read-only export.
cannot "the Docs editor's AI row still bills under the tags it prints — docs-ai-write for Write with AI, docs-ai-shorter / -longer / -grammar for the selection rewrites — and the engine still declares WriteWithAI, MakeShorter, MakeLonger and FixGrammar, the functions its census and markers name" \
    "talyvor-docs internal/ai/engine.go" \
    "[ \"\$(grep -oE '\"docs-ai-(write|shorter|longer|grammar)\"' internal/ai/engine.go | sort -u | tr '\\n' ' ' | sed 's/ \$//')\" = '\"docs-ai-grammar\" \"docs-ai-longer\" \"docs-ai-shorter\" \"docs-ai-write\"' ] && [ \"\$(grep -cE '^func \\(e \\*Engine\\) (WriteWithAI|MakeShorter|MakeLonger|FixGrammar)\\(' internal/ai/engine.go)\" = 4 ]   # in a talyvor-docs checkout. Extraction, not exit status: the tag SET is compared, so a renamed or added tag reds."

cannot "the three issue-attributed Track AI surfaces still pass the ISSUE as the Lens feature tag and search still passes the static track-search (what makes the payer column in areas/track/meteredCostCensus.test.tsx true — the first three charge a ticket, the fourth charges the workspace)" \
    "talyvor-track internal/ai/engine.go" \
    "[ \"\$(grep -cE '^func \\(e \\*Engine\\) (TriageIssue|FindDuplicates|SummarizeThread|SemanticSearch)\\(' internal/ai/engine.go)\" = 4 ] && [ \"\$(grep -c 'callAnthropicViaLens(ctx, issue.WorkspaceID, issue.Identifier,' internal/ai/engine.go)\" = 3 ] && [ \"\$(grep -c 'callEmbeddingsViaLens(ctx, workspaceID, \"track-search\", query)' internal/ai/engine.go)\" = 1 ]   # in a talyvor-track checkout. Counts compared, never grep -c's own status: 3 is the three issue-attributed calls and a drop to 2 is a surface that stopped paying by issue. Verified at b2f282e."

# ── D10 ──────────────────────────────────────────────────────────────────────
# DECISION: apps/web/src/meteredSurfacePopulation.test.ts leaves areas/chat OUT of the metered
#           surface population, so no census counts it and no metered rule is written for it.
# PREMISE:  three talyvor-lens facts, all of them flags or branches rather than impossibilities.
#
# ⚠ THIS IS THE FIRST ENTRY IN THIS REGISTER FOR THE CHAT SEAM, AND THAT IS THE FINDING RATHER
#   THAN A TIDY-UP. Measured at d2f11a3: a grep across all 48 uncheckable entries for
#   session-key / SESSION_KEYS / tlv_sk_ / LXCShadow / shadowSpend / agentKeyID returned ZERO.
#   R8 in settleCommands.test.ts is the rule that exists for exactly this and it iterates the
#   `upstream:` fields of census ROWS — an excluded area has no row, so the obligation never
#   attached. An inclusion whose premise decays gets a wrong NUMBER; an exclusion whose premise
#   decays gets a surface nobody counts, while every census that says "all nine" keeps saying nine.
cannot "areas/chat is EXCLUDED from the metered surface population — a session-key request moves NO LXC in the DEFAULT configuration, which is the whole reason that screen shows a catalog LIST PRICE and claims no bill (R9 in apps/web/src/settleCommands.test.ts joins the exclusion to this entry)" \
    "talyvor-lens internal/proxy/shadow_lxc.go, internal/proxy/agent_allocator.go, internal/config/config.go, internal/auth/manager.go" \
    "[ \"\$(go test ./internal/config/ -run 'TestLoad_SessionKeysAreOffByDefault|TestLoad_LXCShadowSpendEnabledDefaultsOffAndParses' -v 2>&1 | grep -cE '^--- PASS: (TestLoad_SessionKeysAreOffByDefault|TestLoad_LXCShadowSpendEnabledDefaultsOffAndParses) ')\" = 2 ] && [ \"\$(grep -c 'func (p \*Proxy) shadowSpendLXC(' internal/proxy/shadow_lxc.go)\" = 1 ] && [ \"\$(grep -rcE '\.(SpendLXCForAgent|ReserveLXCForAgent|SettleLXCReservation|SpendLXC)\(' --include='*.go' --exclude='*_test.go' internal/proxy | grep -v ':0\$' | LC_ALL=C sort | tr '\n' ' ' | sed 's/ \$//')\" = 'internal/proxy/agent_allocator.go:4 internal/proxy/shadow_lxc.go:1' ] && [ \"\$(grep -rhoE 'APIKeyID: *[A-Za-z0-9_.]+' --include='*.go' --exclude='*_test.go' internal/auth | sed 's/APIKeyID: *//' | LC_ALL=C sort -u | tr '\n' ' ' | sed 's/ \$//')\" = 'key.ID' ]   # NEEDS NO DATABASE — and that is MEASURED, not assumed: the two tests in the first clause live in internal/config and parse environment variables, and both were RUN to PASS in a git archive export with no LENS_TEST_DATABASE_URL set at all. In a talyvor-lens checkout, and every clause was RUN against that read-only export at 1bddd21. The FIRST clause's anchor is a trailing SPACE and not \$: go prints '--- PASS: Name (0.00s)', so the \$ form this was first written with counted ZERO against two PASSING tests and the entry cried wolf on a healthy premise. Only running it showed that — including its negative direction, which is what the third clause exists to record: the first version compared the SET of mover names (sort -u) and ADDING A CALL SITE OF AN EXISTING MOVER DID NOT CHANGE IT, so it could not say no to the one change that matters. Counts per file, not a set of names. The second clause declares the symbol R9 joins on. The FIRST clause is the --- PASS: shape rather than a bare go test for a reason measured here too: TestSessionKey_AuthenticatesWithExactlyTheProxyScope holds the APIKeyID assertion and SKIPS without Postgres, and a bare \`go test\` exits 0 on that skip — so the source extraction in the fourth clause carries that half instead."

# ── D9 ───────────────────────────────────────────────────────────────────────
# DECISION: a missing bundle file 404s instead of answering 200 with index.html, so the deploy
#           checks in README.md §6 and FULL-STACK-DEPLOY.md can read a STATUS CODE for
#           /assets/… and /version.json.
# PREMISE:  the BFF excludes exactly `/assets/` from the SPA fallback (apps/bff/lens.go,
#           bundleAssetsDir), and the web build still emits its files THERE — Vite's default
#           assetsDir, which apps/web/vite.config.ts does not override.
#
# ⚠ THE TWO HALVES ARE IN DIFFERENT LANGUAGES IN DIFFERENT DIRECTORIES AND NEITHER CAN SEE THE
#   OTHER. A Go test proves the BFF refuses `/assets/…`; nothing in it can observe where Vite
#   writes. Set `build: { assetsDir: 'static' }` and every check in both runbooks silently goes
#   back to reading a 200 that means nothing — with the BFF's test suite fully green, because
#   its fixture writes its own assets/ directory.
#
# ⚠ THE FIRST DRAFT OF THIS CHECK GREPPED THE WHOLE FILE FOR `assetsDir` AND VOIDED IMMEDIATELY —
#   on the COMMENT that was added in the same change to warn against setting it. A guard that
#   cannot tell a mention from a setting reports the documentation as the defect. Comment lines
#   are stripped first, and the two directions are controlled: adding `assetsDir: 'static'` to
#   vite.config.ts voids this, and the warning prose alone does not.
#
# ⚠⚠ THE VITE HALF WAS `grep -v … | grep -qE …` AND WOULD HAVE FAILED TOWARD "FINE" IN EXACTLY
#   THE STATE IT EXISTS TO DETECT. Under this script's `-o pipefail`, GNU grep's `-q` exits on
#   the first match and the upstream `grep -v` dies of SIGPIPE, so the pipeline is 141 — non-zero
#   — and `|| _d9_vite=1` fires: "vite still writes there (default assetsDir)" ABOUT A FILE THAT
#   SETS assetsDir. Measured 2026-08-28 in debian:bookworm-slim: D7's identical shape on
#   apps/bff/auth.go returns 141 (10.8 KB still to write after the match), this one on
#   vite.config.ts returns 0 (2 KB to write — the writer finishes first). SO IT IS SAFE ONLY BY
#   THE SIZE OF THE FILE, AND FILES GROW. Counted instead, which reads to EOF. A count that is
#   not a number is -1 and voids, the way D3's already does.
#
# ⚠ THE VITE HALF IS AN ABSENCE TEST. `_d9_vite=1` means "assetsDir is NOT set", which is what a
# missing vite.config.ts also looks like: measured, D9 printed `ok` — "vite still writes there
# (default assetsDir)" — about a build configuration that was not on disk. The BFF half is a
# POSITIVE match and would void on its own, so gating it changes no verdict; it is gated anyway
# so the RULE is uniform — every literal path this file greps is asserted present first — and
# because "lens.go is not there" is a better thing to tell a deployer than "lens.go no longer
# pins bundleAssetsDir".
_d9_read=0
subject apps/bff/lens.go "a missing bundle file 404s, so a deploy check may read its status code" || _d9_read=1
subject apps/web/vite.config.ts "a missing bundle file 404s, so a deploy check may read its status code" || _d9_read=1
# BOTH are asked, and neither short-circuits the other: with both files gone a deployer should
# be told both anchors moved, not the first one this file happens to name.
if [ "${_d9_read}" = 0 ]; then
_d9_bff=0
_d9_vite=0
grep -qE '^const bundleAssetsDir = "assets"$' apps/bff/lens.go 2>/dev/null && _d9_bff=1
_d9_assets=$(grep -vE '^\s*(//|/\*|\*)' apps/web/vite.config.ts 2>/dev/null | grep -cE '\bassetsDir\b')
case "${_d9_assets}" in '' | *[!0-9]*) _d9_assets=-1 ;; esac
[ "${_d9_assets}" = 0 ] && _d9_vite=1
if [ "${_d9_bff}" = 1 ] && [ "${_d9_vite}" = 1 ]; then
    ok "the BFF excludes /assets/ from the SPA fallback and vite still writes there (default assetsDir)"
else
    void "a missing bundle file 404s, so a deploy check may read its status code" \
        "deploy/README.md §6 and deploy/FULL-STACK-DEPLOY.md §Reading verification output" \
        "$( [ "${_d9_bff}" = 1 ] || echo 'apps/bff/lens.go no longer pins bundleAssetsDir = "assets". ' )$( [ "${_d9_vite}" = 1 ] || echo 'apps/web/vite.config.ts now sets assetsDir, so the build writes outside the directory the BFF refuses. ' )A missing asset answers 200 with index.html again and every status-code check in both runbooks passes against a white screen."
fi
fi

# ── verdict ──────────────────────────────────────────────────────────────────
echo
printf 'checked here: %d   stale: %d   uncheckable here: %d\n' "${checked}" "${stale}" "${uncheckable}"
if [ "${stale}" -gt 0 ]; then
    echo
    echo "One or more deploy decisions rest on a premise that has moved."
    echo "Fix the document sections named above — do not silence this script."
    exit 1
fi
echo "All locally-checkable premises still hold."
echo "⚠ The UNCHECKABLE ones are NOT passes. They are the set where 'someone will notice' is"
echo "  still doing the work; run their commands in the named repo before a deploy."
exit 0
