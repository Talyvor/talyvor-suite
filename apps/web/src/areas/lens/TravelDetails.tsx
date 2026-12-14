import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  Dialog,
  Eyebrow,
  Facts,
  Field,
  Icon,
  Input,
  KindTile,
  pocketFocusRing,
  showSnack,
} from "@talyvor/ui/pocket";
import { cn, inlineLink } from "@talyvor/ui";
import { ApiError } from "../../lib/api";
import { BOOK_KEY } from "./AgentBank";
import { KIND_ICON } from "./ThreadServices";
import {
  type Plan,
  type PlanBooking,
  type PlanItem,
  type Traveller,
  type TravellerInput,
  type TravellerShown,
  AgentBankError,
  agentBankApi,
  refusalText,
} from "./agentBankApi";
import { assertOver } from "./passkeys";

// TravelDetails.tsx — B69.33: Services and Plans, stage 2, on the web (talyvor-chat CHAT-DESIGN.md section 10).
//
// Screen 18, "Tickets": a booked plan's tickets and booking codes in one place, the next on top, the rest by day, then
// "Booking codes". Lens keeps them sealed and gives them only to the owner signed in (B69.8); they are read when the
// panel opens and live only in this page's memory: never in the URL, browser storage or a log. One button, "Add to
// calendar", makes an .ics in the browser with each booking's name, time and place, never a code. No Wallet button on
// the web until wallet passes are on (B69.18).
//
// Screen 20, "Traveller details", a panel over Settings: the travellers Lens keeps locked (B69.7), each read back masked
// with every detail "On file"; "Add a traveller", whose details go once to Lens's locked store and nowhere else (the
// fields ask the browser not to remember them); what an agent sees and never sees; and "Who received them". A role
// that may not keep travellers gets nothing: Lens refuses it, and Settings then shows no row at all.
//
// B69.50: a traveller's sheet has "Show with your passkey". The passkey signs the challenge Lens issues for that one
// traveller (B69.48) and Lens answers the details once; they live in the sheet's own state, never a query cache, the
// URL or browser storage, and leave the page on "Hide" or when the sheet closes. With no key: a line and the way to add one.

export const TRAVELLERS_PATH = "/settings/travellers";
export const TRAVELLERS_KEY = ["travellers"] as const;
const SENDS_KEY = ["traveller-sends"] as const;
const bookingsKey = (plan: string) => ["plan-bookings", plan] as const;

/** The line under every tickets panel (CHAT-DESIGN.md section 10, word for word, the agent's name in it). */
export const onlyYouLine = (agent: string) =>
  `Only you see these. ${agent} knows a ticket exists, never its code. They are never on a shared page.`;

const dayName = (d: Date) =>
  d.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const clock = (at: string) =>
  new Date(at).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

/** When a booked item starts: its from, else its day, else when it was booked. */
function startsAt(b: PlanBooking, it?: PlanItem): string {
  return it?.from ?? (it?.day ? `${it.day}T00:00:00Z` : b.booked_at);
}

/** "Fri 11 Dec" for a booked item's day. */
function dayOf(b: PlanBooking, it?: PlanItem): string {
  return dayName(new Date(it?.day ? `${it.day}T00:00:00Z` : startsAt(b, it)));
}

/** "Maya and Dana": whose tickets they are. */
function holders(b: PlanBooking): string {
  const names = [...new Set((b.tickets ?? []).map((t) => t.holder).filter(Boolean))];
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const ticketsCount = (n: number) => `${n} ticket${n === 1 ? "" : "s"}`;

/** An .ics of the booked items, made in the browser: each one's name, time and place. Never a code or a traveller. */
export function calendarFile(plan: Plan): string {
  const esc = (v: string) => v.replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");
  const stamp = (at: string) => new Date(at).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Talyvor//Plan//EN", "CALSCALE:GREGORIAN"];
  for (const it of (plan.items ?? []).filter((i) => i.state === "booked")) {
    if (!it.from && !it.day) continue;
    lines.push("BEGIN:VEVENT", `UID:${it.id}@talyvor.com`, `DTSTAMP:${stamp(new Date().toISOString())}`);
    if (it.from) {
      lines.push(`DTSTART:${stamp(it.from)}`);
      if (it.to) lines.push(`DTEND:${stamp(it.to)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${(it.day ?? "").replace(/-/g, "")}`);
    }
    lines.push(`SUMMARY:${esc(it.title)}`);
    if (it.where) lines.push(`LOCATION:${esc(it.where)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

function addToCalendar(plan: Plan) {
  const url = URL.createObjectURL(new Blob([calendarFile(plan)], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "plan.ics";
  a.click();
  URL.revokeObjectURL(url);
  showSnack({ title: "Calendar file downloaded", line: "Open it to add these to your calendar." });
}

function TicketLinks({ plan, b }: { plan: Plan; b: PlanBooking }) {
  return (
    <span className="flex flex-wrap gap-2">
      {(b.tickets ?? []).map((t) => (
        <Button key={t.id} asChild variant="secondary" size="sm">
          <a href={agentBankApi.ticketFile(plan.id, b.id, t.id)} download data-testid="ticket-file">
            <Icon name="download" size={14} />
            {t.holder ? `Ticket for ${t.holder}` : "Ticket"}
          </a>
        </Button>
      ))}
    </span>
  );
}

/** Screen 18 on the web: a booked plan's tickets and booking codes, the owner's only. */
export function TicketsPanel({
  plan,
  agentName,
  onClose,
}: {
  plan: Plan;
  agentName: string;
  onClose: () => void;
}) {
  const q = useQuery({
    queryKey: bookingsKey(plan.id),
    queryFn: () => agentBankApi.planBookings(plan.id),
    retry: false,
    gcTime: 0,
  });
  const items = new Map((plan.items ?? []).map((i) => [i.id, i]));
  const bookings = [...(q.data?.bookings ?? [])].sort((a, b) =>
    startsAt(a, items.get(a.item_id)).localeCompare(startsAt(b, items.get(b.item_id))),
  );
  const now = new Date().toISOString();
  const next = bookings.find((b) => startsAt(b, items.get(b.item_id)) >= now);
  const days = new Map<string, PlanBooking[]>();
  for (const b of bookings) {
    const d = dayOf(b, items.get(b.item_id));
    days.set(d, [...(days.get(d) ?? []), b]);
  }
  const codes = bookings.filter((b) => b.booking_code);
  const forbidden = q.error instanceof ApiError && q.error.status === 403;

  return (
    <Dialog open onClose={onClose} position="panel" title="Tickets">
      <div className="grid gap-5 overflow-y-auto" data-testid="tickets-panel">
        {q.isPending ? (
          <p className="text-body text-ink-2">Reading your tickets…</p>
        ) : forbidden ? (
          <p className="text-body text-ink-2" data-testid="tickets-not-yours">
            Only the account’s owner sees tickets and booking codes.
          </p>
        ) : q.isError ? (
          <p role="alert" className="text-body text-ink">
            Your tickets could not be read just now. You can try again.
          </p>
        ) : (
          <>
            {next ? (
              <div
                data-testid="ticket-next"
                data-solid="true"
                className="grid gap-3 rounded-solid bg-page p-4 shadow-pocket"
              >
                <span className="flex items-center gap-2 text-ink-3">
                  <Icon name={KIND_ICON[next.kind] ?? "invoices"} size={16} />
                  <Eyebrow>{`Next · ${dayOf(next, items.get(next.item_id))}`}</Eyebrow>
                </span>
                <span className="flex items-start gap-3.5">
                  <span className="grid min-w-0 flex-1 gap-1">
                    <span className="font-display text-title font-bold leading-tight text-ink">
                      {next.title}
                    </span>
                    <span className="text-reading text-ink-2">
                      {[
                        items.get(next.item_id)?.from ? clock(items.get(next.item_id)?.from ?? "") : "",
                        items.get(next.item_id)?.where ?? "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {holders(next) ? (
                      <span className="mt-1.5 text-reading font-semibold text-ink">{holders(next)}</span>
                    ) : null}
                    {next.booking_code ? (
                      <span className="text-body text-ink-2">
                        Booking <span className="font-figure">{next.booking_code}</span>
                      </span>
                    ) : null}
                  </span>
                  {(next.tickets ?? [])
                    .filter((t) => t.content_type === "image/png")
                    .slice(0, 1)
                    .map((t) => (
                      <img
                        key={t.id}
                        src={agentBankApi.ticketFile(plan.id, next.id, t.id)}
                        alt={`The ticket’s code for ${t.holder}`}
                        className="size-28 shrink-0 rounded-tile bg-page object-contain p-1"
                      />
                    ))}
                </span>
                <TicketLinks plan={plan} b={next} />
                <Button
                  variant="secondary"
                  icon={<Icon name="clock" size={16} />}
                  onClick={() => addToCalendar(plan)}
                >
                  Add to calendar
                </Button>
              </div>
            ) : null}
            {[...days.entries()].map(([day, list]) => (
              <section key={day} className="grid gap-2" data-testid="tickets-day">
                <h3 className="text-head text-ink">{day}</h3>
                <Card tone="white" className="grid gap-1 py-2.5">
                  {list.map((b) => {
                    const it = items.get(b.item_id);
                    const n = (b.tickets ?? []).length;
                    return (
                      <div key={b.id} className="grid gap-2 border-t border-line py-2 first:border-t-0">
                        <span className="flex items-center gap-3">
                          <KindTile on="white" icon={<Icon name={KIND_ICON[b.kind] ?? "invoices"} size={18} />} />
                          <span className="grid min-w-0 flex-1">
                            <span className="text-reading font-semibold text-ink">
                              {it?.from ? `${b.title}, ${clock(it.from)}` : b.title}
                            </span>
                            <span className="text-body text-ink-2">
                              {[holders(b), b.service_name, n ? ticketsCount(n) : ""].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                        </span>
                        {n ? <TicketLinks plan={plan} b={b} /> : null}
                      </div>
                    );
                  })}
                </Card>
              </section>
            ))}
            {!next && bookings.length ? (
              <Button
                variant="secondary"
                icon={<Icon name="clock" size={16} />}
                onClick={() => addToCalendar(plan)}
              >
                Add to calendar
              </Button>
            ) : null}
            {codes.length ? (
              <section className="grid gap-2" data-testid="booking-codes">
                <h3 className="text-head text-ink">Booking codes</h3>
                <Facts
                  facts={codes.map((b) => ({
                    label: b.service_name,
                    value: <span className="font-figure">{b.booking_code}</span>,
                  }))}
                />
              </section>
            ) : null}
            <p className="flex items-start gap-2 px-1 text-caption text-ink-2">
              <Icon name="lock" size={15} className="mt-0.5 shrink-0" />
              <span>{onlyYouLine(agentName)}</span>
            </p>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** The travellers Lens keeps, or null for a role Lens refuses: such a role gets nothing. */
function useTravellers() {
  const q = useQuery({
    queryKey: TRAVELLERS_KEY,
    queryFn: agentBankApi.travellers,
    retry: false,
  });
  const refused = q.error instanceof ApiError && (q.error.status === 403 || q.error.status === 404);
  return { q, refused };
}

/** A letter from each of the first two words, as a person's face is drawn in Chats ("Harbour Trips" is HT). */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

function Initials({ name }: { name: string }) {
  return (
    <span
      data-testid="initials"
      className="grid size-10 shrink-0 place-items-center rounded-pill bg-cloud-2 text-caption font-semibold text-ink"
    >
      {initials(name)}
    </span>
  );
}

/** A row that is one control: the title is the button, stretched over the whole row, and the line under it says what
 *  it is (as PlanShare's rows). */
function StretchRow({
  leading,
  title,
  line,
  onClick,
  testId,
}: {
  leading: React.ReactNode;
  title: string;
  line: string;
  onClick: () => void;
  testId: string;
}) {
  return (
    <div
      data-testid={testId}
      className="relative flex min-h-14 items-center gap-3 rounded-control border-t border-line py-2 text-ink transition-colors duration-fast first:border-t-0 hover:bg-tint"
    >
      {leading}
      <span className="grid min-w-0 flex-1">
        <button
          type="button"
          onClick={onClick}
          className={cn(
            "block text-left text-reading font-semibold after:absolute after:inset-0 after:rounded-control",
            pocketFocusRing,
          )}
        >
          {title}
        </button>
        <span className="text-body text-ink-2">{line}</span>
      </span>
      <Icon name="chev" size={16} className="text-ink-3" />
    </div>
  );
}

/** Settings' row for Traveller details; nothing at all for a role that may not keep them. */
export function TravellerSettingsCard() {
  const { q, refused } = useTravellers();
  if (refused || q.isPending) return null;
  const n = (q.data?.travellers ?? []).length;
  return (
    <nav aria-label="Traveller details" data-testid="travellers-settings">
      <Link
        to={TRAVELLERS_PATH}
        className={cn("flex items-center gap-3 rounded-card bg-cloud p-4 text-ink", pocketFocusRing)}
      >
        <KindTile icon={<Icon name="lock" size={18} />} />
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-reading font-semibold">Traveller details</span>
          <span className="text-body text-ink-3">
            {q.isError ? "Passports, kept locked" : `Passports, kept locked · ${n} traveller${n === 1 ? "" : "s"}`}
          </span>
        </span>
        <Icon name="chev" size={16} className="text-ink-3" />
      </Link>
    </nav>
  );
}

/** What a traveller's sheet calls each detail Lens keeps (Lens B69.7's on_file names). */
const FIELD_LABELS: [string, string][] = [
  ["name", "Name as on the passport"],
  ["passport_number", "Passport number"],
  ["passport_expiry", "Valid to"],
  ["date_of_birth", "Date of birth"],
  ["nationality", "Nationality"],
  ["loyalty", "Loyalty numbers"],
];

/** The details Lens answered for a signed show, as the sheet lists them. */
function shownFacts(d: TravellerShown["details"]) {
  const loyalty = (d.loyalty ?? []).map((l) => `${l.programme} ${l.number}`).join(", ");
  return [
    { label: "Name as on the passport", value: `${d.given_names} ${d.surname}`.trim() },
    { label: "Passport number", value: d.passport_number },
    { label: "Valid to", value: d.passport_expiry },
    { label: "Date of birth", value: d.date_of_birth },
    { label: "Nationality", value: d.nationality },
    { label: "Loyalty numbers", value: loyalty },
  ].filter((f): f is { label: string; value: string } => !!f.value);
}

/** One traveller: every detail "On file" until the passkey signs for them, then the details until Hide or closing. */
function TravellerSheet({ t, onClose }: { t: Traveller; onClose: () => void }) {
  const qc = useQueryClient();
  const remove = useMutation({
    mutationFn: () => agentBankApi.removeTraveller(t.id),
    onSuccess: () => {
      showSnack({ title: `${t.first_name} is removed. The record is deleted` });
      onClose();
      return qc.invalidateQueries({ queryKey: TRAVELLERS_KEY });
    },
  });
  // The details live here only: not in react-query, whose caches outlive the sheet.
  const [shown, setShown] = useState<TravellerShown["details"] | null>(null);
  const [showing, setShowing] = useState(false);
  const [showProblem, setShowProblem] = useState<"no-key" | string | null>(null);
  const show = async () => {
    setShowing(true);
    setShowProblem(null);
    try {
      const assertion = await assertOver(await agentBankApi.travellerShowChallenge(t.id));
      setShown((await agentBankApi.showTraveller(t.id, assertion)).details);
    } catch (err) {
      if (err instanceof AgentBankError && err.status === 409) setShowProblem("no-key");
      else if (err instanceof DOMException && err.name === "NotAllowedError") setShowProblem("Cancelled. Nothing is shown.");
      else setShowProblem(refusalText(err));
    } finally {
      setShowing(false);
    }
  };
  const ends = t.passport?.match(/ends (\S+)$/)?.[1];
  return (
    <Dialog
      open
      onClose={onClose}
      title={t.first_name}
      actions={
        <>
          <Button variant="secondary" onClick={() => remove.mutate()} disabled={remove.isPending}>
            Remove
          </Button>
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      <div data-testid="traveller-sheet" className="grid gap-3">
        {shown ? (
          <div data-testid="traveller-shown" className="grid gap-3">
            <Facts facts={shownFacts(shown)} />
            <Button variant="secondary" onClick={() => setShown(null)}>
              Hide
            </Button>
          </div>
        ) : (
          <>
            <Facts
              facts={FIELD_LABELS.filter(([k]) => t.fields?.[k]).map(([k, label]) => ({
                label,
                value: k === "passport_number" && ends ? `On file, ends ${ends}` : (t.fields?.[k] ?? "On file"),
              }))}
            />
            {showProblem === "no-key" ? (
              <div className="flex flex-wrap items-center gap-3" data-testid="traveller-show-no-key">
                <p className="text-body font-semibold text-ink">Add a passkey to see a traveller&apos;s details</p>
                <Link to="/settings/devices" className={cn(inlineLink, "text-body font-semibold text-ink")}>
                  Approvals and devices
                </Link>
              </div>
            ) : (
              <Button variant="secondary" onClick={() => void show()} disabled={showing}>
                <Icon name="lock" size={16} />
                Show with your passkey
              </Button>
            )}
            {showProblem && showProblem !== "no-key" ? (
              <p role="alert" className="text-body text-ink">
                {showProblem}
              </p>
            ) : null}
          </>
        )}
        {remove.isError ? (
          <p role="alert" className="text-body text-ink">
            Nothing changed. You can try again.
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

const EMPTY: TravellerInput = {
  given_names: "",
  surname: "",
  date_of_birth: "",
  nationality: "",
  passport_number: "",
  passport_expiry: "",
};

/** Add a traveller: the details go once to Lens's locked store. The browser is asked never to remember a field. */
export function AddTravellerSheet({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<TravellerInput>(EMPTY);
  const add = useMutation({
    mutationFn: (t: TravellerInput) => agentBankApi.addTraveller(t),
    onSuccess: (t) => {
      setForm(EMPTY);
      showSnack({ title: `${t.first_name} is kept locked` });
      onClose();
      return qc.invalidateQueries({ queryKey: TRAVELLERS_KEY });
    },
  });
  const set = (k: keyof TravellerInput) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const field = (k: keyof TravellerInput, label: string, type = "text") => (
    <Field label={label}>
      <Input
        name={`traveller-${k}`}
        type={type}
        value={form[k] ?? ""}
        onChange={set(k)}
        autoComplete="off"
        spellCheck={false}
      />
    </Field>
  );
  const error =
    add.error instanceof AgentBankError && add.error.status === 400 && add.error.sentence
      ? add.error.sentence.replace(/^economy: traveller: /, "")
      : add.isError
        ? "Nothing was kept. You can try again."
        : "";
  return (
    <Dialog open onClose={onClose} title="Add a traveller">
      <form
        method="post"
        autoComplete="off"
        data-testid="add-traveller"
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate(form);
        }}
      >
        <p className="text-body text-ink-2">
          Sent straight to the service when you book. Never through a chat, and never to the company that runs an
          agent’s AI.
        </p>
        {field("given_names", "Given names")}
        {field("surname", "Surname")}
        {field("date_of_birth", "Date of birth", "date")}
        {field("nationality", "Nationality")}
        {field("passport_number", "Passport number")}
        {field("passport_expiry", "Valid to", "date")}
        {error ? (
          <p role="alert" className="text-body text-ink">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2.5">
          <Button type="button" variant="secondary" onClick={onClose}>
            Not now
          </Button>
          <Button type="submit" disabled={add.isPending || !form.given_names.trim() || !form.surname.trim()}>
            Keep it locked
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Screen 20 on the web: Traveller details, a panel over Settings. */
export function TravellersScreen() {
  const { q, refused } = useTravellers();
  const sends = useQuery({
    queryKey: SENDS_KEY,
    queryFn: agentBankApi.travellerSends,
    retry: false,
    enabled: q.isSuccess,
  });
  const book = useQuery({ queryKey: BOOK_KEY, queryFn: agentBankApi.book, retry: false });
  const [open, setOpen] = useState<Traveller | null>(null);
  const [adding, setAdding] = useState(false);
  if (refused)
    return (
      <p className="text-body text-ink-2" data-testid="travellers-not-yours">
        Only the account’s owner keeps traveller details.
      </p>
    );
  const travellers = q.data?.travellers ?? [];
  const agents = book.data?.agents ?? [];
  const agent = agents.length === 1 ? agents[0].name : "";
  const firsts = travellers.map((t) => t.first_name);
  const names =
    firsts.length < 2 ? (firsts[0] ?? "") : `${firsts.slice(0, -1).join(", ")} and ${firsts[firsts.length - 1]}`;
  return (
    <div data-design="pocket" className="grid content-start gap-4.5" data-testid="travellers">
      <section className="grid gap-2 px-1" data-testid="travellers-locked">
        <span className="grid size-12 place-items-center rounded-pill bg-ink text-on-primary">
          <Icon name="lock" size={20} />
        </span>
        <p className="font-display text-title font-bold text-ink">Kept locked in Talyvor.</p>
        <p className="text-reading text-ink-2">
          Sent straight to the service when you book. Never through a chat, and never to the company that runs an
          agent’s AI.
        </p>
      </section>
      <section className="grid gap-2">
        <h3 className="text-head text-ink">Travellers</h3>
        <Card tone="white" className="grid py-2">
          {q.isError ? (
            <p role="alert" className="py-2 text-body text-ink">
              Your travellers could not be read just now. You can try again.
            </p>
          ) : null}
          {travellers.map((t) => (
            <StretchRow
              key={t.id}
              testId="traveller-row"
              leading={<Initials name={t.first_name} />}
              title={t.first_name}
              line={t.passport ?? "On file"}
              onClick={() => setOpen(t)}
            />
          ))}
          <StretchRow
            testId="add-traveller-row"
            leading={
              <span className="grid size-10 shrink-0 place-items-center rounded-pill bg-cloud-2">
                <Icon name="plus" size={18} />
              </span>
            }
            title="Add a traveller"
            line="Type it as on the passport"
            onClick={() => setAdding(true)}
          />
        </Card>
      </section>
      <section className="grid gap-2">
        <h3 className="text-head text-ink">{agent ? `What ${agent} sees` : "What your agents see"}</h3>
        <Card tone="white" className="grid gap-3">
          {travellers.length ? (
            <div data-testid="agent-sees-line" className="grid gap-1 rounded-card-tight bg-cloud px-3.5 py-2.5 text-ink">
              <span className="flex items-center gap-1.5 text-body text-ink">
                {agent || "Your agent"}
                <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-pill px-1.5 text-caption text-ink-2 shadow-edge">
                  <Icon name="agents" size={13} />
                  AI agent
                </span>
              </span>
              <p className="text-reading">{`Traveller details are on file for ${names}, so I can book.`}</p>
            </div>
          ) : null}
          <Facts
            facts={[
              { label: agent ? `${agent} sees` : "Your agents see", value: "“On file”, and a first name" },
              {
                label: agent ? `${agent} never sees` : "Your agents never see",
                value: "Passport numbers, dates of birth, nationality",
              },
            ]}
          />
        </Card>
      </section>
      <section className="grid gap-2" data-testid="traveller-sends">
        <h3 className="text-head text-ink">Who received them</h3>
        <Card tone="white" className="grid py-2">
          {(sends.data?.sends ?? []).length ? (
            (sends.data?.sends ?? []).map((s, i) => (
              <div key={`${s.service_id}-${s.traveller_id}-${i}`} className="flex items-center gap-3 border-t border-line py-2 first:border-t-0">
                <Initials name={s.service} />
                <span className="grid min-w-0 flex-1">
                  <span className="text-reading font-semibold text-ink">{s.service}</span>
                  <span className="text-body text-ink-2">
                    {`${s.traveller} · for ${s.plan} · ${new Date(s.sent_at).toLocaleString("en-GB", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    }).replace(",", " at")}`}
                  </span>
                </span>
              </div>
            ))
          ) : (
            <p className="py-2 text-body text-ink-2">No service has received them yet.</p>
          )}
        </Card>
      </section>
      <p className="px-1 text-caption text-ink-2">
        A service gets them only when you book with it. Remove a traveller and the record is deleted.
      </p>
      {open ? <TravellerSheet t={open} onClose={() => setOpen(null)} /> : null}
      {adding ? <AddTravellerSheet onClose={() => setAdding(false)} /> : null}
    </div>
  );
}
