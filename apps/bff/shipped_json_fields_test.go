package main

// EVERY FIELD THIS SERVICE SHIPS AS JSON MUST BE FILLED BY SOMETHING.
//
// Go zero-fills a field omitted from a keyed composite literal SILENTLY. Add
// `Foo string `+"`json:\"foo\"`"+` to a response type, forget the construction site, and the
// build succeeds, the tests pass, and every client receives `"foo": ""` — a
// value that looks measured and is structural.
//
// THIS ESTATE HAS SHIPPED THAT CLASS THREE TIMES, ALWAYS ONE LAYER DOWN:
//
//	talyvor-lens  token_events.cached      — a structural 0 reported as a measured
//	                                         cache hit rate, and separately
//	                                         estimated_savings_usd = $0.00 for a year.
//	talyvor-track members.avatar_url       — TEXT NOT NULL DEFAULT '', no writer, served
//	                                         on three surfaces, with a comment that said
//	                                         "Track already stores the field" (W3.66,
//	                                         internal/schemaguard).
//
// The BFF is where that kind of value reaches a person. This file asks the same
// question about the layer above the database: of the fields this service puts
// on the wire, is there any that nothing can ever fill?
//
// ⚠ THE ANSWER TODAY IS NONE, AND THAT IS WHY THIS IS A GUARD AND NOT A FIX.
// Every json-tagged field on every struct this service builds is set, at every
// construction site or by an assignment declared below. This file makes that a
// maintained fact instead of a fact about one afternoon.
//
// ⚠ IT ADDS NO PERMISSION, REMOVES NONE, AND CHANGES NO BEHAVIOUR.

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"testing"
)

// ---------------------------------------------------------------------------
// DECLARED CLASSIFICATION
//
// Every NAMED struct carrying json tags must be in exactly one of these two
// maps. An unclassified one reds the test, so a new response type cannot arrive
// without somebody saying which direction it travels.
// ---------------------------------------------------------------------------

// builtByThisService: the BFF fills these itself, so an unfilled field is a
// value this process invented. These are the ones worth checking.
var builtByThisService = map[string]string{
	"mcpResponse":          "the MCP server's JSON-RPC answer to an assistant, built in handleMCP (B40.7)",
	"mcpError":             "the JSON-RPC error inside an mcpResponse, built by mcpErr (B40.7)",
	"assistantDraft":       "a payee or mandate an assistant asked for, kept for the person to confirm, built in keepDraft (B40.35)",
	"connectedAssistant":   "one assistant the person connected, listed by handleConnectedAssistants from its grant (B40.8)",
	"assistantClient":      "one assistant the Keys page may cap, listed by handleMoneyAssistantLimits from its grant (B41.14)",
	"connectCeiling":       "the most an assistant may give a new agent, set and read back on Settings → Connect your AI (B52.6)",
	"assistantCall":        "one tool call of a connected assistant, built in auditToolCall and read back for Settings (B52.3)",
	"chatTool":             "a Lens MCP tool Chat may offer a model, rebuilt from Lens's tools/list in handleChatTools (B28.349)",
	"chatToolResult":       "one Chat tool call's text and isError, assembled from Lens's tools/call content in handleChatToolCall (B28.349)",
	"connectorTool":        "one of a person's MCP connector's tools, rebuilt from its tools/list in handleConnectorTools (B28.122)",
	"chatShareMessage":     "one turn of a shared chat, decoded from the screen's POST and re-encoded in chatShareRequest (B28.127)",
	"homeAddress":          "the person's home address, decoded from the identity check's POST and re-encoded for Lens in handleVerificationIdentity (B61.46)",
	"tokenLimit":           "one token's limit of an agent's spend permission, decoded from the Limits screen's POST and re-encoded for Lens in handleAgentSpendPermissionPrepare (B48.48)",
	"binaryVersion":        "build identity of this binary; assembled by describeBinary",
	"sealedSession":        "the session sealed into its own cookie id, filled from a session in sessionSealer.seal (B17.40)",
	"sealedCheck":          "the phone check sealed into its own id, filled from a phoneCheck in checkSealer.seal (B61.115)",
	"bundleVersion":        "identity of the web bundle on disk; assembled by readBundleVersion",
	"convertQuote":         "the LENS->LXC quote returned to the money screen",
	"distillState":         "the distill panel's state, assembled in readDistillState",
	"featuresBudget":       "the Features screen's spending-limit reading (B18.22): none, one, or several",
	"featuresBudgetLimit":  "the one workspace-wide limit, projected from Lens's budget in projectBudget",
	"featuresState":        "the Features screen's settings, projected field by field in readFeatures",
	"featuresGuardrails":   "the two guardrail switches readFeatures lifts off Lens's guardrail policy",
	"answerFeedback":       "what Lens removed when an answer was marked wrong, from POST /v1/feedback (B23.12)",
	"patternMiningState":   "whether the workspace shares routing patterns and whether the deployment mines them, from Lens's GET …/pattern-mining/opt-in (B18.55)",
	"lensBudget":           "a Lens budget as GET/POST/PATCH /v1/workspaces/{ws}/budgets answers it (B18.22)",
	"tareSavingsTotal":     "Tare's savings for the Features screen: Lens's per-work-item rows summed, estimates labelled as such",
	"storedAnswersCounts":  "what a workspace has stored, or what a deletion removed, as Lens's GET/DELETE /v1/workspaces/{ws}/stored-answers answers it (B21.4)",
	"storedAnswersReading": "the Features screen's stored-answer counts, and the workspace name a deletion is confirmed with (B21.4)",
	"deletionRequest":      "a request to delete everything, projected from Lens's /v1/workspaces/{ws}/deletion-requests: id, status and dates only (B21.4)",
	"docsGenerateBody":     "request body this service POSTs to the Docs changelog route",
	"docsSuggestTitleBody": "request body this service POSTs to the Docs suggest-title route",
	"docsSummarizeBody":    "request body this service POSTs to the Docs transform route",
	"docsWriteBody":        "request body this service POSTs to the Docs write route (B2.3)",
	"docsTranslateBody":    "request body this service POSTs to the Docs translate route",
	"versionResponse":      "the /api/version payload",
	"operatorWorkspace":    "one row of the operator screen (B18.25), joined by workspace id from four Lens reads in handleOperatorWorkspaces",
	"fxRates":              "the ECB's euro rates for /api/fx (B28.22), lifted out of the daily XML file in parseECBDaily",
	"taskReply":            "a task's answer to Chat (B28.359), built field by field in handleAgentTask from the model's reply and the key's revoke",
	"taskUsage":            "the task's tokens, summed from the provider's two usage shapes in runTask (B28.359)",
}

// decodedFromUpstream: written wholesale by encoding/json from an upstream
// reply. The BFF never fills these, so "no assignment" is correct rather than
// suspicious and checking them would report the decoder as a defect.
var decodedFromUpstream = map[string]string{
	"publicPlan":             "Lens's public read of a shared plan, decoded in readPlanShare so only the fields the page draws are passed on (B69.29)",
	"keyAnswer":              "a key's answer to a sign-in challenge, decoded from the request body and relayed to Lens (B61.25)",
	"keySignedIn":            "Lens's answer to POST /v1/auth/passkey/finish, decoded in handleKeySignInFinish and handleUnlock (B61.25)",
	"lensPerson":             "Lens's person in its phone and key sign-in answers, decoded with them (B61.25)",
	"numberMove":             "a move of a person's number in Lens's POST /v1/auth/phone/number-moves/claim answer, decoded in claimNumberMoves (B61.91)",
	"talyAnswer":             "Lens's model proxy's Anthropic Messages answer to Taly, decoded in talyAsk (B45.41)",
	"talyTurn":               "a turn of the desktop app's ask_taly thread, decoded in askTaly and sent on to the model (B45.41)",
	"pendingRequest":         "a request in Lens's GET /v1/money/payment-requests?status=pending_approval, decoded in mcpApprovals (B45.41)",
	"mcpMessage":             "an assistant's JSON-RPC message POSTed to /mcp, decoded in handleMCP (B40.7)",
	"dueBill":                "a bill in Lens's GET /v1/money/bills, decoded in mcpBillsDue and shown less its printed bank details (B40.36)",
	"mcpPayeeDetails":        "an assistant's create_payee_request arguments, decoded wholesale in mcpCreatePayeeRequest and kept for the person to save (B40.35)",
	"mcpReply":               "Lens's POST /mcp JSON-RPC reply, decoded in mcpCall() (B28.349)",
	"invoiceLine":            "one line of an invoice, decoded from the screen's POST and re-encoded wholesale in handleMoneyInvoices (B30.97)",
	"cryptoBatchLine":        "one line of a crypto batch, decoded from the screen's POST and re-encoded wholesale in cryptoBatchBody (B48.57)",
	"connectorBody":          "the browser's body naming a connector, its token and a tool call, decoded wholesale in readConnectorBody (B28.122)",
	"chatPrompt":             "one named prompt, decoded from Lens's GET /v1/prompts list or POST /v1/prompts reply in handleChatPrompts (B28.370)",
	"uploadedDocument":       "one document uploaded in Chat, decoded from Lens's GET /v1/documents list in handleDocumentList (B28.380)",
	"provisionResult":        "Lens's POST /v1/provision reply, decoded in provision()",
	"personAccount":          "one account in Lens's POST /v1/provision list reply, decoded in listAccounts and served on /api/accounts with current added (B61.8)",
	"roleAccount":            "one account in Lens's POST /v1/provision/roles list reply, decoded in roleAccounts and served on /api/roles and /api/accounts with its role (B28.70)",
	"workspaceMember":        "one member in Lens's GET /v1/workspaces/{ws}/members reply, decoded in handleWorkspaceMembers and served on /api/workspace/members without its identity (B52.36)",
	"trackBootstrapResult":   "Track's POST /v1/bootstrap reply, decoded in bootstrapTrackWorkspace()",
	"trackProjectCreateBody": "request body this service POSTs to Track's project create (B4.2), built from four chosen fields",
	"trackBoardCreateBody":   "request body this service POSTs to Track's issue-board link create (B27.30), built from the one chosen field",
	"trackCycleCreateBody":   "request body this service POSTs to Track's cycle create (B4.1), built from three chosen fields",
	"lensWorkspaceRecord":    "Lens's GET /v1/workspaces/{id} reply, decoded in lensWorkspace() (B17.2)",
	"passkeyAssertion":       "an approval's passkey assertion, decoded wholesale from the browser's approve/deny body and relayed to Lens as it came (B19.10)",
	"recoveryPasskeyBody":    "the new passkey of a key recovery, decoded from the browser's body and relayed to Lens with only its own fields (B55.54)",
	"recoveryDeviceBody":     "the new phone key of a key recovery, decoded from the browser's body and relayed to Lens with only its own fields (B55.54)",
	"mandateGrant":           "a mandate grant, decoded field by field from the Pay screen's grant or challenge body and relayed to Lens as it came (B55.56)",
	"cardAddress":            "a physical card's postal address, decoded from the browser's order body and relayed to Lens with only its own fields (B53.12)",
	"workspaceRequest":       "Lens's B59.27 request record, decoded from its GET and POST /v1/workspaces/{id}/requests replies and shown without its workspace or filer (B59.28)",
	"helpMessage":            "one line of a Help chat, kept by help_chat.go and served on GET /api/help/chat with only what the panel shows (B61.38)",
	"helpPage":               "one help page, decoded from the embedded help_pages.json the Help chat answers from (B61.38)",
	"businessDetails":        "a Business workspace's company details, decoded from the browser's PUT body and from Lens's B59.30 GET and PUT /v1/workspaces/{id}/business replies, and passed on with only its own fields (B59.31)",
	"businessPerson":         "one person with control inside businessDetails, decoded with it (B59.31)",
	"pricedPlan":             "Lens's public GET /v1/billing/plans reply, decoded in readPlans() and served on /api/pricing (B28.5)",
	"routingRecommendation":  "Lens's GET /v1/workspaces/{id}/routing/recommendation reply, decoded in handleRoutingRecommendation() and served on /api/routing/recommendation (B28.364)",
	"planCard":               "Lens's public GET /v1/billing/plans reply, decoded in readPlans() and served on /api/pricing (B32.14)",
	"companyPlan":            "one company plan's price in Lens's public GET /v1/billing/plans reply, served on /api/pricing (B32.14)",
	"planGates":              "Lens's public GET /v1/public/plan-gates reply, decoded in readPlanGates() and served on /api/pricing (B32.14)",
	"planGate":               "one plan's gates in Lens's public GET /v1/public/plan-gates reply, served on /api/pricing (B32.14)",
	"publicFees":             "Lens's public GET /v1/public/fees reply, decoded in readFees() and served on /api/pricing (B32.14)",
	"planLadders":            "Lens's public GET /v1/public/plans reply, decoded in readLadders() and served on /api/pricing (B61.59)",
	"ladderPlan":             "one plan of a ladder in Lens's public GET /v1/public/plans reply, served on /api/pricing (B61.59)",
	"lensPricing":            "Lens's public GET /v1/pricing reply, decoded in readCardPayments() and served on /api/pricing (B51.3)",
	"publicLabels":           "Lens's public GET /v1/public/labels reply, decoded in readLabels() and served on /api/pricing (B56.9)",
	"publicCountries":        "Lens's public GET /v1/public/countries reply, decoded in readCountries() and served on /api/pricing (B61.110)",
	"simulatedPayee":         "a simulated payment's payee, decoded from the browser's rules/simulate body and relayed to Lens as it came (B28.30)",
	"payeeAllowance":         "an always-allow (B41.4), decoded from the browser's approve or rules/simulate body and relayed to Lens as it came",
	"ruleBoostBody":          "a boost to judge (B55.14), decoded from the browser's rules-challenge body and relayed to Lens as it came",
	"sellerTIN":              "one of a seller's TINs, decoded from the browser's seller-tax PUT body and relayed to Lens as it came (B32.60)",
	"marketParent":           "a listing version a new listing builds on, decoded from the browser's publish body and relayed to Lens as it came (B32.58)",
	"taskKey":                "Lens's POST …/agents/{id}/keys reply, decoded in issueTaskKey() and held only for the task (B28.359)",
	"planAllowance":          "one of the plan's allowances in Lens's GET /v1/workspaces/{ws}/plan reply, decoded in handleWorkspacePlan() and passed on for Pay's fee line (B61.116)",
}

// filledByAssignment names fields that are NOT set in a composite literal but
// ARE set by `x.Field = ...` later. A composite-literal census cannot see those
// — that idiom is the reason the first version of this measurement produced two
// false positives on version.go.
//
// Each entry names the file, and the test asserts an assignment to that field
// still exists there. Without that check an entry would go on excusing a field
// forever after the assignment it points at was deleted.
//
// ⚠ THE STRENGTH OF THAT CHECK, STATED RATHER THAN IMPLIED, BECAUSE A CONTROL
// MEASURED IT: the assertion is per-FILE and per-FIELD-NAME, not per-branch and
// not per-type. `Verdict` is assigned in six arms of one switch, so deleting ONE
// arm does not red this test — only deleting them all does. It is a rot detector
// for the whole excuse, not a coverage check on the arms, and it cannot tell one
// type's `Commit` from another's in the same file. Both limits are acceptable
// here because the map is three entries that a human reads; neither would be
// acceptable as the map grows, and the fix then is go/types, not a wider regexp.
var filledByAssignment = map[string]assignSite{
	"bundleVersion.Stamped":   {"version.go", "false until the bundle stamp parses; set with Commit at the one success return"},
	"versionResponse.Agree":   {"version.go", "left nil unless BOTH sides are stamped — two unknowns are not a match, and a false `true` would tell an operator the deploy is consistent when nothing was established"},
	"versionResponse.Verdict": {"version.go", "assigned in every arm of the comparison switch, so the conclusion is in words rather than reconstructed from the fields"},
}

// ⚠ THIS MAP IS DELIBERATELY SMALLER THAN THE FIRST DRAFT, AND THE GUARD IS WHAT
// SHRANK IT. Five more entries were written here — all four distillState fields
// and bundleVersion.Commit — and TestFilledByAssignmentEntriesStillAssign
// rejected every one as excusing nothing: distillState has no keyed composite
// literal at all, so no site can omit a field, and Commit is omitempty. An
// exemption list that accepts entries it does not need is a place things go to
// stop being checked.

type assignSite struct{ file, why string }

// Vacuity floors — literals, deliberately not derived from what they defend.
const (
	minNonTestFiles  = 15
	minTaggedStructs = 8
)

// ---------------------------------------------------------------------------

type structFacts struct {
	jsonFields  []jsonField
	compSites   []string          // "file:line"
	setAtSite   []map[string]bool // per composite site
	anySiteSeen bool
}

type bffFacts struct {
	named      map[string]*structFacts
	assignedIn map[string]map[string]bool // file -> field name -> assigned there
	anonVars   []anonStruct
	files      int
	decodeArgs map[string]bool // "file:&name"
}

type anonStruct struct {
	file string
	line int
	bind string
	n    int
}

func scanBFF(t *testing.T) *bffFacts {
	t.Helper()
	f := &bffFacts{
		named:      map[string]*structFacts{},
		assignedIn: map[string]map[string]bool{},
		decodeArgs: map[string]bool{},
	}
	fset := token.NewFileSet()

	err := filepath.Walk(".", func(p string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		if info.IsDir() || !strings.HasSuffix(p, ".go") || strings.HasSuffix(p, "_test.go") {
			return nil
		}
		parsed, perr := parser.ParseFile(fset, p, nil, 0)
		if perr != nil {
			// Never skip a file we cannot read: a skipped file silently shrinks
			// the set of assignments and manufactures unfilled fields.
			t.Fatalf("parse %s: %v", p, perr)
		}
		f.files++
		rel := filepath.Base(p)

		ast.Inspect(parsed, func(n ast.Node) bool {
			switch x := n.(type) {
			case *ast.TypeSpec:
				st, ok := x.Type.(*ast.StructType)
				if !ok {
					return true
				}
				if fl := jsonFieldNames(st); len(fl) > 0 {
					sf := f.named[x.Name.Name]
					if sf == nil {
						sf = &structFacts{}
						f.named[x.Name.Name] = sf
					}
					sf.jsonFields = append(sf.jsonFields, fl...)
				}

			case *ast.ValueSpec:
				// var NAME struct{ ... json tags ... } — an inline struct.
				if st, ok := x.Type.(*ast.StructType); ok {
					if fl := jsonFieldNames(st); len(fl) > 0 {
						bind := ""
						if len(x.Names) > 0 {
							bind = x.Names[0].Name
						}
						f.anonVars = append(f.anonVars, anonStruct{rel, fset.Position(x.Pos()).Line, bind, len(fl)})
					}
				}

			case *ast.AssignStmt:
				for _, lhs := range x.Lhs {
					if se, ok := lhs.(*ast.SelectorExpr); ok {
						if f.assignedIn[rel] == nil {
							f.assignedIn[rel] = map[string]bool{}
						}
						f.assignedIn[rel][se.Sel.Name] = true
					}
				}

			case *ast.CompositeLit:
				id, ok := x.Type.(*ast.Ident)
				if !ok {
					return true
				}
				sf := f.named[id.Name]
				if sf == nil {
					sf = &structFacts{}
					f.named[id.Name] = sf
				}
				set := map[string]bool{}
				keyed := false
				for _, e := range x.Elts {
					if kv, ok := e.(*ast.KeyValueExpr); ok {
						if k, ok := kv.Key.(*ast.Ident); ok {
							set[k.Name] = true
							keyed = true
						}
					}
				}
				// A POSITIONAL literal sets every field by definition. Recorded
				// as such rather than read as "sets nothing", which would be the
				// wrong direction.
				if len(x.Elts) > 0 && !keyed {
					set["<positional>"] = true
				}
				sf.compSites = append(sf.compSites, rel+":"+strconv.Itoa(fset.Position(x.Pos()).Line))
				sf.setAtSite = append(sf.setAtSite, set)
				sf.anySiteSeen = true

			case *ast.CallExpr:
				if sel, ok := x.Fun.(*ast.SelectorExpr); ok {
					// Claims is go-oidc's IDToken.Claims, which is a
					// json.Unmarshal into the argument — a decode target under
					// another name.
					// lensDoor and decodeDoor (phone_signin.go, B61.25) are a json.Unmarshal of Lens's answer and a
					// Decode of the request body into their argument, the same.
					if sel.Sel.Name == "Decode" || sel.Sel.Name == "Unmarshal" || sel.Sel.Name == "Claims" ||
						sel.Sel.Name == "lensDoor" || sel.Sel.Name == "decodeDoor" {
						for _, a := range x.Args {
							if u, ok := a.(*ast.UnaryExpr); ok {
								if id, ok := u.X.(*ast.Ident); ok {
									f.decodeArgs[rel+":"+id.Name] = true
								}
							}
						}
					}
				}
			}
			return true
		})
		return nil
	})
	if err != nil {
		t.Fatalf("walk: %v", err)
	}

	if f.files < minNonTestFiles {
		t.Fatalf("VACUITY: walked only %d non-test files (floor %d) — did the walk read the package?",
			f.files, minNonTestFiles)
	}
	tagged := 0
	for _, sf := range f.named {
		if len(sf.jsonFields) > 0 {
			tagged++
		}
	}
	if tagged < minTaggedStructs {
		t.Fatalf("VACUITY: found only %d json-tagged named structs (floor %d)", tagged, minTaggedStructs)
	}
	return f
}

// jsonField carries the one tag option that decides whether an unset field can
// ship a structural zero at all.
//
// ⚠ AN `omitempty` FIELD THAT IS NOT SET IS ABSENT FROM THE JSON, NOT ZERO IN IT,
// and that distinction is the whole rule. version.go relies on it deliberately:
// "Commit is omitempty ON PURPOSE: an unstamped build reports NO commit rather
// than a commit called 'dev', so `jq .commit` yields null instead of a
// plausible-looking string." A guard that demanded those be filled would be
// arguing against the correct design. Only a field WITHOUT omitempty can put a
// zero on the wire that reads as a measurement.
type jsonField struct {
	name      string
	omitempty bool
}

func fieldNames(fs []jsonField) string {
	out := make([]string, 0, len(fs))
	for _, f := range fs {
		out = append(out, f.name)
	}
	return strings.Join(out, ", ")
}

func jsonFieldNames(st *ast.StructType) []jsonField {
	var out []jsonField
	for _, fl := range st.Fields.List {
		if fl.Tag == nil {
			continue
		}
		tv, err := strconv.Unquote(fl.Tag.Value)
		if err != nil {
			continue
		}
		tag := reflect.StructTag(tv).Get("json")
		if tag == "" || strings.HasPrefix(tag, "-") {
			continue
		}
		omit := false
		for _, opt := range strings.Split(tag, ",")[1:] {
			if opt == "omitempty" {
				omit = true
			}
		}
		for _, nm := range fl.Names {
			out = append(out, jsonField{nm.Name, omit})
		}
	}
	return out
}

// TestEveryJSONTaggedStructIsClassified stops a new response type arriving
// without anybody saying which direction it travels — which is the only reason
// the next test can tell "the decoder fills it" apart from "nothing fills it".
func TestEveryJSONTaggedStructIsClassified(t *testing.T) {
	f := scanBFF(t)
	for name, sf := range f.named {
		if len(sf.jsonFields) == 0 {
			continue
		}
		_, out := builtByThisService[name]
		_, in := decodedFromUpstream[name]
		switch {
		case out && in:
			t.Errorf("%s is in BOTH builtByThisService and decodedFromUpstream", name)
		case out, in:
		default:
			t.Errorf("UNCLASSIFIED JSON STRUCT %s (fields: %s).\n"+
				"    Add it to builtByThisService if this service fills it, or to\n"+
				"    decodedFromUpstream if encoding/json fills it from an upstream reply.\n"+
				"    The distinction is what lets the next test tell a decoder-written field\n"+
				"    apart from one nothing fills.", name, fieldNames(sf.jsonFields))
		}
	}
	for name := range builtByThisService {
		if f.named[name] == nil || len(f.named[name].jsonFields) == 0 {
			t.Errorf("builtByThisService names %s, which is not a json-tagged struct in this "+
				"package any more — delete the entry", name)
		}
	}
	for name := range decodedFromUpstream {
		if f.named[name] == nil || len(f.named[name].jsonFields) == 0 {
			t.Errorf("decodedFromUpstream names %s, which is not a json-tagged struct in this "+
				"package any more — delete the entry", name)
		}
	}
}

// TestEveryShippedJSONFieldIsFilled is the guard proper: for a struct this
// service builds, every json field must be set at EVERY construction site, or
// declared in filledByAssignment.
func TestEveryShippedJSONFieldIsFilled(t *testing.T) {
	f := scanBFF(t)
	checked := 0

	names := make([]string, 0, len(builtByThisService))
	for n := range builtByThisService {
		names = append(names, n)
	}
	sort.Strings(names)

	for _, name := range names {
		sf := f.named[name]
		if sf == nil {
			continue // reported by the classification test
		}
		for i, site := range sf.compSites {
			set := sf.setAtSite[i]
			if set["<positional>"] {
				continue // a positional literal sets every field
			}
			if len(set) == 0 {
				continue // an empty literal is a deliberate zero value, e.g. a sentinel
			}
			for _, jf := range sf.jsonFields {
				// An omitempty field that is unset is ABSENT, not a zero on the
				// wire — it cannot be read as a measurement, so it is out of
				// this guard's population by construction.
				if jf.omitempty {
					continue
				}
				fld := jf.name
				if set[fld] {
					continue
				}
				key := name + "." + fld
				if _, ok := filledByAssignment[key]; ok {
					continue
				}
				t.Errorf("UNFILLED SHIPPED FIELD: %s is not set at %s.\n"+
					"    Go zero-fills an omitted field in a keyed composite literal silently, so\n"+
					"    this ships a value that looks measured and is structural. Either set it\n"+
					"    here, or — if it is filled by a later `x.%s = ...` — declare it in\n"+
					"    filledByAssignment with the file and the reason.", key, site, fld)
			}
			checked++
		}
	}
	if checked == 0 {
		t.Fatal("VACUITY: no construction site was checked at all")
	}
}

// TestFilledByAssignmentEntriesStillAssign stops the excuse outliving the
// assignment. An entry here suppresses a field from the check above forever; if
// the assignment is deleted, the field silently becomes unfilled with a comment
// explaining why that is fine.
func TestFilledByAssignmentEntriesStillAssign(t *testing.T) {
	f := scanBFF(t)
	if len(filledByAssignment) == 0 {
		t.Fatal("VACUITY: no entries declared, so this test verifies nothing")
	}
	for key, site := range filledByAssignment {
		dot := strings.LastIndexByte(key, '.')
		if dot < 0 {
			t.Errorf("filledByAssignment key %q is not Struct.Field", key)
			continue
		}
		structName, field := key[:dot], key[dot+1:]
		if _, ok := builtByThisService[structName]; !ok {
			t.Errorf("filledByAssignment names %s, whose struct is not in builtByThisService", key)
		}
		// An entry that excuses nothing is dead weight, and dead weight is how an
		// exemption list becomes a place things go to stop being checked. An
		// entry is NEEDED only if the field is non-omitempty AND absent from at
		// least one keyed construction site.
		if sf := f.named[structName]; sf != nil {
			needed := false
			for i, set := range sf.setAtSite {
				_ = i
				if set["<positional>"] || len(set) == 0 {
					continue
				}
				for _, jf := range sf.jsonFields {
					if jf.name == field && !jf.omitempty && !set[field] {
						needed = true
					}
				}
			}
			if !needed {
				t.Errorf("filledByAssignment entry %s excuses nothing: the field is either\n"+
					"    omitempty (so an unset value is ABSENT, not a zero) or already set at\n"+
					"    every construction site. Delete the entry — an exemption that exempts\n"+
					"    nothing still reads as one.\n    declared reason: %s", key, site.why)
			}
		}
		if !f.assignedIn[site.file][field] {
			t.Errorf("%s is declared filled by assignment in %s, but that file contains NO\n"+
				"    assignment to a field named %q any more. Either the assignment was removed —\n"+
				"    in which case the field is now unfilled and this entry is hiding it — or it\n"+
				"    moved, and this entry must name where.\n    declared reason: %s",
				key, site.file, field, site.why)
		}
	}
}

// TestInlineJSONStructsAreDecodeTargets defends the blind spot that made the
// first version of this measurement wrong by a third.
//
// A TypeSpec-only walk sees 41 of this package's json-tagged fields; there are
// 67. The other 26 are on INLINE anonymous structs (`var in struct{...}`), and
// every one of them today is an upstream-reply or request-body decode target,
// which is why they need no filling. The day somebody builds a RESPONSE inline,
// it would be invisible to the guard above — so this test requires each inline
// json struct to be handed to Decode or Unmarshal in its own file.
func TestInlineJSONStructsAreDecodeTargets(t *testing.T) {
	f := scanBFF(t)
	if len(f.anonVars) == 0 {
		t.Fatal("VACUITY: no inline json-tagged structs found, so this test verifies nothing")
	}
	for _, a := range f.anonVars {
		if a.bind == "" {
			t.Errorf("%s:%d declares an inline json struct bound to nothing", a.file, a.line)
			continue
		}
		if !f.decodeArgs[a.file+":"+a.bind] {
			t.Errorf("the inline json struct %s at %s:%d (%d tagged field(s)) is NOT passed to\n"+
				"    Decode or Unmarshal in that file, so it is not an upstream-reply decode\n"+
				"    target. If this service BUILDS it and ships it, give it a named type and\n"+
				"    classify it — otherwise its fields are outside every check in this file.",
				a.bind, a.file, a.line, a.n)
		}
	}
}
