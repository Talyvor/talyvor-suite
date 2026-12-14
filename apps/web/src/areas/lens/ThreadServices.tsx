import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Chip,
  Dialog,
  Eyebrow,
  Icon,
  type IconName,
  Input,
  Money,
  pocketFocusRing,
} from "@talyvor/ui/pocket";
import { cn, inlineLink } from "@talyvor/ui";
import { isSessionExpired } from "../../lib/productState";
import { CHATS_KEY } from "./ChatsPage";
import {
  type Plan,
  type PlanItem,
  type ServiceMoney,
  type ThreadAttachment,
  type ThreadItem,
  type ThreadPlanOption,
  type ThreadQuestions,
  AgentBankError,
  agentBankApi,
} from "./agentBankApi";

// ThreadServices.tsx — B69.27: Services and Plans, stage 1, in an agent's chat on the web (talyvor-chat CHAT-DESIGN.md
// sections 9 and 10: screen 12 up to the plan card, and screen 15). Everything that carries a price is a solid card drawn
// from Lens's own records — the options the agent added to a plan from its own search, and the plan as it is now (Lens
// B69.3) — never from the agent's words, which stay bubbles. Every price is the full price with taxes and fees in, with
// its cancelling terms and the service it comes from. The + in the message box adds a photo, a PDF or a link (Lens
// B69.5); a photo leaves this browser without its EXIF and GPS. Nothing here moves money: no tangerine, which is only
// for a yes.

export const PLANS_KEY = ["plans"] as const;

/** The words under a strip of options (CHAT-DESIGN.md section 9, approved). */
export const STRIP_LINE =
  "Cheapest first after your photo. No service pays to be shown first.";

/** At most this many options side by side in one strip. */
export const STRIP_MAX = 3;

/** At most this many photos, PDFs and links in one message (Lens B69.5). */
export const ADDED_MAX = 4;

/** The + sheet's first line and its locked last line (CHAT-DESIGN.md section 9, word for word). */
export const addFirstLine = (name: string) =>
  `${name}’s service and the company that runs its AI see what you add here.`;
export const addLastLine = (name: string) =>
  `Never add a passport or a card here. Traveller details have their own locked place, and ${name} only sees “on file”.`;

/** The types a photo may be in, and a file (Lens B69.5 reads the type from the bytes and refuses any other). */
const PHOTO_TYPES = "image/jpeg,image/png,image/heic,image/webp";
const FILE_TYPES = "application/pdf";

function Price({ m }: { m: ServiceMoney }) {
  return <Money minor={m.amount_minor} currency={m.currency} />;
}

const dayMonth = (at: string) =>
  new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const clock = (at: string) =>
  new Date(at).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

/** The cancelling line on an option: "Free to cancel until 9 Dec", or "No refund" when its service gave no such day. */
export function cancelLine(it: PlanItem): string {
  return it.cancellable_until
    ? `Free to cancel until ${dayMonth(it.cancellable_until)}`
    : "No refund";
}

/** Nights between an option's from and to, for a stay; 0 when it is not a stay or its service gave no dates. */
export function nights(it: PlanItem): number {
  if (it.kind !== "stays" || !it.from || !it.to) return 0;
  return Math.max(
    0,
    Math.round(
      (new Date(it.to).getTime() - new Date(it.from).getTime()) / 86_400_000,
    ),
  );
}

/** "2 nights, taxes and fees in", or "Taxes and fees in". */
export function stayLine(it: PlanItem): string {
  const n = nights(it);
  return n > 0
    ? `${n} ${n === 1 ? "night" : "nights"}, taxes and fees in`
    : "Taxes and fees in";
}

export const KIND_ICON: Record<string, IconName> = {
  stays: "home",
  flights: "globe",
  events: "invoices",
  tables: "user",
};

/** Cheapest first; an option its service gave no full price for ("Pay there") after every priced one. */
export function cheapestFirst(options: ThreadPlanOption[]): ThreadPlanOption[] {
  return [...options].sort((a, b) => {
    const pa = a.item.price?.amount_minor ?? Infinity;
    const pb = b.item.price?.amount_minor ?? Infinity;
    return pa === pb ? 0 : pa < pb ? -1 : 1;
  });
}

export type ThreadRow =
  { day: string; key: string } | { item: ThreadItem; key: string };
export type ServicesRow =
  ThreadRow | { strip: ThreadPlanOption[]; key: string };

/**
 * Options the agent added one after another to the same plan, as strips of at most STRIP_MAX side by side, in the place
 * the first of them was added. Every other row stays as it is.
 */
export function stripRows(rows: ThreadRow[]): ServicesRow[] {
  const out: ServicesRow[] = [];
  for (const r of rows) {
    const o =
      "item" in r && r.item.kind === "option" ? r.item.option : undefined;
    if (!o) {
      out.push(r);
      continue;
    }
    const last = out.at(-1);
    if (
      last &&
      "strip" in last &&
      last.strip.length < STRIP_MAX &&
      last.strip[0].plan_id === o.plan_id
    )
      last.strip.push(o);
    else out.push({ strip: [o], key: `strip:${o.item.id}` });
  }
  return out;
}

/** Choosing an option: it goes in the plan, and any other of its strip that was in the plan goes back to an option. */
function useChoose(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      planId,
      item,
      others,
    }: {
      planId: string;
      item: string;
      others: string[];
    }) => {
      let plan = await agentBankApi.setPlanItem(planId, item, "chosen");
      for (const o of others)
        plan = await agentBankApi.setPlanItem(planId, o, "option");
      return plan;
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["agent-thread", agentId] }),
        qc.invalidateQueries({ queryKey: PLANS_KEY }),
        qc.invalidateQueries({ queryKey: CHATS_KEY }),
      ]),
  });
}

/** "In the plan" with its tick: what an option is, not a control, so it is never a button that does nothing. */
function InThePlan() {
  return (
    <span
      data-testid="in-the-plan"
      className="flex h-11 w-full items-center justify-center gap-2 rounded-pill bg-primary px-4 font-semibold text-on-primary"
    >
      <Icon name="check" size={16} />
      In the plan
    </span>
  );
}

const failed = (e: unknown) =>
  isSessionExpired(e)
    ? "Nothing changed. Sign in again, then try once more."
    : "Nothing changed. You can try again.";

function Picture({ it, className }: { it: PlanItem; className: string }) {
  return it.picture_url ? (
    <img
      src={it.picture_url}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      className={cn("w-full object-cover", className)}
    />
  ) : (
    <span
      aria-hidden="true"
      className={cn(
        "grid w-full place-items-center bg-cloud-2 text-ink-3",
        className,
      )}
    >
      <Icon name={KIND_ICON[it.kind] ?? "doc"} size={28} />
    </span>
  );
}

/** The service's name with its link mark: where the price and the terms come from. */
function Source({ it }: { it: PlanItem }) {
  return (
    <span
      className="flex items-center gap-1 text-caption text-ink-3"
      data-testid="option-source"
    >
      {it.source}
      <Icon name="arrow" size={12} className="-rotate-45" />
    </span>
  );
}

function OptionCard({
  o,
  chosen,
  onChoose,
  onOpen,
  busy,
}: {
  o: ThreadPlanOption;
  chosen: boolean;
  onChoose: () => void;
  onOpen: () => void;
  busy: boolean;
}) {
  const it = o.item;
  return (
    <div
      data-testid="option-card"
      data-solid="true"
      data-chosen={chosen ? "true" : undefined}
      className={cn(
        "grid w-51.5 shrink-0 snap-start content-start gap-1.5 overflow-hidden rounded-bubble bg-page pb-3 shadow-pocket",
        chosen && "ring-2 ring-ink",
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        className={cn("grid gap-1.5 text-left", pocketFocusRing)}
        aria-label={`${it.title}, in full`}
      >
        <Picture it={it} className="h-24" />
        <span
          className="px-3 text-reading font-semibold leading-snug text-ink"
          data-testid="option-title"
        >
          {it.title}
        </span>
      </button>
      <span
        className="px-3 font-display text-pocket-dialog font-bold leading-none text-ink"
        data-testid="option-price"
      >
        {it.price ? <Price m={it.price} /> : "Pay there"}
      </span>
      <span className="grid gap-0.5 px-3 text-caption font-normal text-ink-2">
        <span>{stayLine(it)}</span>
        <span data-testid="option-cancel">{cancelLine(it)}</span>
        <Source it={it} />
      </span>
      <span className="px-3 pt-1">
        {it.state === "booked" ? (
          <span
            data-testid="option-booked"
            className="flex h-11 w-full items-center justify-center gap-2 rounded-pill bg-primary px-4 font-semibold text-on-primary"
          >
            <Icon name="check" size={16} />
            Booked
          </span>
        ) : chosen ? (
          <InThePlan />
        ) : (
          <Button
            variant="secondary"
            className="h-11 w-full"
            disabled={busy}
            onClick={onChoose}
          >
            Choose
          </Button>
        )}
      </span>
    </div>
  );
}

/** A strip of options, cheapest first, with its line under it. Choosing one changes the plan and its total at once. */
export function OptionStrip({
  strip,
  agentId,
  onOpen,
}: {
  strip: ThreadPlanOption[];
  agentId: string;
  onOpen: (o: ThreadPlanOption) => void;
}) {
  const choose = useChoose(agentId);
  const shown = cheapestFirst(strip);
  return (
    <div
      className="grid w-full min-w-0 gap-1.5 justify-self-start"
      data-testid="option-strip"
    >
      <div className="flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-0.5 pb-2 pt-0.5">
        {shown.map((o) => (
          <OptionCard
            key={o.item.id}
            o={o}
            chosen={o.item.state === "chosen"}
            busy={choose.isPending}
            onOpen={() => onOpen(o)}
            onChoose={() =>
              choose.mutate({
                planId: o.plan_id,
                item: o.item.id,
                others: shown
                  .filter((x) => x !== o && x.item.state === "chosen")
                  .map((x) => x.item.id),
              })
            }
          />
        ))}
      </div>
      <p className="text-caption font-normal text-ink-2">{STRIP_LINE}</p>
      {choose.isError ? (
        <p role="alert" className="text-caption text-ink">
          {failed(choose.error)}
        </p>
      ) : null}
    </div>
  );
}

/** B69.45 — the answers chosen so far: Lens's record, or the answer this page just gave before the thread is read again. */
export function chosenAnswers(
  asked: ThreadQuestions,
  kept: Record<string, number>,
): (number | null)[] {
  return asked.questions.map((q) => q.chosen ?? kept[q.id] ?? null);
}

const pill =
  "inline-flex h-8.5 items-center gap-1.5 whitespace-nowrap rounded-pill px-3.5 text-body font-semibold";

/**
 * B69.45 — the agent's questions to its owner (CHAT-DESIGN.md section 9, screen 12, "Three questions"; Lens B69.44): a
 * glass block, the agent's, a label and its answers as pills for each. A tap answers that question once, through the
 * app server, and the answer reaches the agent as its owner's message. Afterwards the block stays as a record: the
 * chosen answer an ink pill with a tick, the others outlined. Nothing here moves money.
 */
export function QuestionsBlock({
  asked,
  agentId,
  onAnswered,
}: {
  asked: ThreadQuestions;
  agentId: string;
  /** The owner's message that carried the answer, so the thread can wait for the agent's reply. */
  onAnswered?: (message: string) => void;
}) {
  const qc = useQueryClient();
  const [kept, setKept] = useState<Record<string, number>>({});
  const answer = useMutation({
    mutationFn: ({ question, n }: { question: string; n: number }) =>
      agentBankApi.answerQuestion(agentId, question, n),
    onSuccess: (out, { question, n }) => {
      setKept((k) => ({ ...k, [question]: n }));
      if (out.message?.id) onAnswered?.(out.message.id);
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["agent-thread", agentId] }),
        qc.invalidateQueries({ queryKey: CHATS_KEY }),
      ]),
  });
  const chosen = chosenAnswers(asked, kept);
  return (
    <div
      data-testid="thread-questions"
      className="mr-10 grid w-full max-w-95 gap-3 justify-self-start rounded-bubble bg-cloud px-4 py-3.5 shadow-edge"
    >
      {asked.questions.map((q, i) => {
        const pick = chosen[i];
        return (
          <div
            key={q.id}
            role="group"
            aria-labelledby={`question-${q.id}`}
            data-testid="thread-question"
            data-answered={pick !== null ? "true" : undefined}
            className="grid gap-1.5"
          >
            <span
              id={`question-${q.id}`}
              className="text-micro font-semibold text-ink-2"
            >
              {q.label}
            </span>
            <span className="flex flex-wrap gap-2">
              {q.answers.map((a, n) =>
                pick === null ? (
                  <button
                    key={n}
                    type="button"
                    disabled={answer.isPending}
                    onClick={() => answer.mutate({ question: q.id, n })}
                    className={cn(
                      pill,
                      "border border-line bg-page text-ink transition-colors duration-fast hover:bg-cloud-2 disabled:text-ink-3",
                      pocketFocusRing,
                    )}
                  >
                    {a}
                  </button>
                ) : n === pick ? (
                  <span
                    key={n}
                    data-testid="question-chosen"
                    className={cn(pill, "bg-primary text-on-primary")}
                  >
                    <Icon name="check" size={15} />
                    {a}
                    <span className="sr-only"> (your answer)</span>
                  </span>
                ) : (
                  <span
                    key={n}
                    data-testid="question-not-chosen"
                    className={cn(pill, "border border-line text-ink-2")}
                  >
                    {a}
                  </span>
                ),
              )}
            </span>
          </div>
        );
      })}
      {answer.isError ? (
        <p role="alert" className="text-caption text-ink">
          {answer.error instanceof AgentBankError && answer.error.status === 409
            ? "This question was answered already."
            : failed(answer.error)}
        </p>
      ) : null}
    </div>
  );
}

/** A day's label on the plan card: "FRI 11 DEC". */
function dayLabel(day: string): string {
  const d = new Date(`${day}T12:00:00`);
  return d.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/** The earliest time a chosen item's price is held until, or null. */
export function holdsUntil(items: PlanItem[]): string | null {
  const times = items.map((i) => i.holds_until).filter((t): t is string => !!t);
  if (!times.length) return null;
  return times.reduce((a, b) => (new Date(b) < new Date(a) ? b : a));
}

/** The plan's dates and people under its title: "11 to 13 Dec · 2 people". */
export function planSub(plan: Plan): string {
  const days = plan.days ?? [];
  const when = !days.length
    ? ""
    : days.length === 1
      ? dayMonth(days[0])
      : `${dayMonth(days[0])} to ${dayMonth(days[days.length - 1])}`;
  const who = plan.people > 1 ? `${plan.people} people` : "";
  return [when, who].filter(Boolean).join(" · ");
}

/**
 * The plan card (CHAT-DESIGN.md section 9): "Plan" and its chip, the title, its dates and people, then each day with what
 * is chosen for it, then the total with taxes and fees in, what each person pays, and how long the prices hold. Every
 * figure is Lens's.
 */
/** B69.33 — "Tickets and booking codes · <n> items · kept in this plan", the row on a booked plan's card. */
export const ticketsLine = (n: number) =>
  `${n} item${n === 1 ? "" : "s"} · kept in this plan`;

/** B69.33 — the row on a booked plan's card that opens its tickets (screen 18's way in). */
export function TicketsRow({ plan, onOpen }: { plan: Plan; onOpen: (plan: Plan) => void }) {
  const n = (plan.items ?? []).filter((i) => i.state === "booked").length;
  if (!n) return null;
  // The title is the button, stretched over the row; the line under it says what is inside.
  return (
    <div
      data-testid="plan-tickets"
      className="relative flex min-h-12 items-center gap-2.5 rounded-inset bg-cloud px-3 py-2 text-ink transition-colors duration-fast hover:bg-cloud-2"
    >
      <Icon name="invoices" size={18} />
      <span className="grid min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onOpen(plan)}
          className={cn(
            "block text-left text-reading font-semibold after:absolute after:inset-0 after:rounded-inset",
            pocketFocusRing,
          )}
        >
          Tickets and booking codes
        </button>
        <span className="text-caption text-ink-2">{ticketsLine(n)}</span>
      </span>
      <Icon name="chev" size={16} className="text-ink-3" />
    </div>
  );
}

export function PlanCard({
  plan,
  onOpen,
  onShare,
  onTickets,
  agentName,
}: {
  plan: Plan;
  onOpen: (o: ThreadPlanOption) => void;
  /** B69.29 — opens "Share this plan". */
  onShare?: (plan: Plan) => void;
  /** B69.33 — opens the plan's tickets and booking codes, once something in it is booked. */
  onTickets?: (plan: Plan) => void;
  /** B57.277 — whose plan it is: with part of it booked, the facts say what "<agent> books now". */
  agentName?: string;
}) {
  // B69.32 — a booked item stays on the card, saying so; with part of the plan booked, the rest is the owner's to book.
  const chosen = (plan.items ?? []).filter((i) => i.state === "chosen" || i.state === "booked");
  const inPart = plan.status !== "booked" && chosen.some((i) => i.state === "booked") && chosen.some((i) => i.state === "chosen");
  const byDay = new Map<string, PlanItem[]>();
  for (const it of chosen)
    byDay.set(it.day ?? "", [...(byDay.get(it.day ?? "") ?? []), it]);
  const days = [...byDay.keys()].sort((a, b) =>
    a === "" ? 1 : b === "" ? -1 : a.localeCompare(b),
  );
  const holds = holdsUntil(chosen.filter((i) => i.state === "chosen"));
  const booked = plan.status === "booked";
  return (
    <div
      data-testid="plan-card"
      data-solid="true"
      className="grid w-full max-w-85 justify-self-start gap-3 rounded-solid bg-page p-4 shadow-pocket wide:max-w-95"
    >
      <span className="flex items-center gap-2">
        <span className="text-ink-3">
          <Icon name="doc" size={16} />
        </span>
        <Eyebrow className="flex-1">Plan</Eyebrow>
        {booked ? (
          <Chip tone="good" dot>
            Booked
          </Chip>
        ) : inPart ? (
          <Chip tone="good" dot>
            Booked in part
          </Chip>
        ) : plan.status === "cancelled" ? (
          <Chip tone="plain">Cancelled</Chip>
        ) : (
          <Chip tone="plain" dot>
            Not booked yet
          </Chip>
        )}
      </span>
      <span className="grid gap-0.5">
        <span className="font-display text-pocket-dialog font-bold leading-tight text-ink">
          {plan.title}
        </span>
        {planSub(plan) ? (
          <span className="text-body text-ink-2">{planSub(plan)}</span>
        ) : null}
      </span>
      {!chosen.length ? (
        <p className="text-body text-ink-2" data-testid="plan-empty">
          Nothing is in the plan yet. Choose an option and it shows here.
        </p>
      ) : (
        days.map((day) => (
          <div
            key={day || "any"}
            className="grid gap-1.5"
            data-testid="plan-day"
          >
            {day ? (
              <span className="text-pocket-eyebrow uppercase text-ink-3">
                {dayLabel(day)}
              </span>
            ) : null}
            {(byDay.get(day) ?? []).map((it) => (
              <div
                key={it.id}
                data-testid="plan-item"
                className="flex min-h-12 items-center gap-2.5 px-1 py-1"
              >
                <span className="grid size-8.5 shrink-0 place-items-center rounded-tile bg-cloud-2 text-ink">
                  <Icon name={KIND_ICON[it.kind] ?? "doc"} size={18} />
                </span>
                <span className="grid min-w-0 flex-1">
                  <button
                    type="button"
                    data-testid="plan-item-title"
                    onClick={() =>
                      onOpen({
                        plan_id: plan.id,
                        plan_title: plan.title,
                        item: it,
                      })
                    }
                    className={cn(
                      "truncate rounded-tick text-left text-reading font-semibold text-ink hover:text-ink-2 transition-colors duration-fast",
                      pocketFocusRing,
                    )}
                  >
                    {it.title}
                  </button>
                  {/* B57.277 — as screen 12 draws it: a booked item keeps its own line (a table with nothing to pay says
                      "Booked · no deposit"), and with part of the plan booked the rest is yours to book. */}
                  <span className="truncate text-caption font-normal text-ink-2">
                    {it.state === "booked" && !(it.price && it.price.amount_minor > 0)
                      ? "Booked · no deposit"
                      : `${it.source} · ${it.state === "chosen" && inPart ? "yours to book" : cancelLine(it)}`}
                  </span>
                </span>
                <span className="shrink-0 font-figure text-reading font-semibold text-ink" data-testid="plan-item-price">
                  {it.price && it.price.amount_minor > 0 ? (
                    <Price m={it.price} />
                  ) : (
                    "Pay there"
                  )}
                </span>
              </div>
            ))}
          </div>
        ))
      )}
      {(plan.totals ?? []).length > 0 ? (
        <dl
          className="grid gap-1.5 rounded-inset bg-cloud px-3.5 py-2.5 text-body"
          data-testid="plan-facts"
        >
          {(plan.totals ?? []).map((t) => (
            <div key={t.currency} className="grid gap-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-2">Total, taxes and fees in</dt>
                <dd
                  className="font-display text-head font-bold text-ink"
                  data-testid="plan-total"
                >
                  <Money minor={t.total_minor} currency={t.currency} />
                </dd>
              </div>
              {plan.people > 1 ? (
                <div className="flex justify-between gap-3 border-t border-line pt-1.5">
                  <dt className="text-ink-2">Each person</dt>
                  <dd className="font-figure text-ink" data-testid="plan-each">
                    <Money minor={t.each_person_minor} currency={t.currency} />
                  </dd>
                </div>
              ) : null}
              {inPart && agentName ? (
                <div className="flex justify-between gap-3 border-t border-line pt-1.5" data-testid="plan-books-now">
                  <dt className="text-ink-2">{`${agentName} books now`}</dt>
                  <dd className="font-figure text-ink">
                    <Money
                      minor={chosen
                        .filter((i) => i.state === "booked" && i.price?.currency === t.currency)
                        .reduce((n, i) => n + (i.price?.amount_minor ?? 0), 0)}
                      currency={t.currency}
                    />
                  </dd>
                </div>
              ) : null}
            </div>
          ))}
        </dl>
      ) : null}
      {holds && !booked ? (
        <p
          className="flex items-center gap-1.5 text-caption font-normal text-ink-2"
          data-testid="plan-holds"
        >
          <Icon name="clock" size={14} />
          {`These prices hold until ${clock(holds)}.`}
        </p>
      ) : null}
      {onTickets ? <TicketsRow plan={plan} onOpen={onTickets} /> : null}
      {onShare && plan.status !== "cancelled" ? (
        <Button
          variant="secondary"
          icon={<Icon name="send" size={16} />}
          onClick={() => onShare(plan)}
        >
          Share this plan
        </Button>
      ) : null}
    </div>
  );
}

/** The plan an option belongs to, as Lens has it now. */
function usePlan(planId: string | undefined) {
  return useQuery({
    queryKey: PLANS_KEY,
    queryFn: agentBankApi.plans,
    enabled: !!planId,
    select: (d) => (d.plans ?? []).find((p) => p.id === planId),
  });
}

/** Items of the same plan and kind an option can be compared with. */
export function compareWith(plan: Plan | undefined, it: PlanItem): PlanItem[] {
  return (plan?.items ?? []).filter(
    (x) => x.id !== it.id && x.kind === it.kind,
  );
}

function Fact({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-t border-line py-2 first:border-t-0">
      <dt className="text-ink-2">{term}</dt>
      <dd className="text-right text-ink">{children}</dd>
    </div>
  );
}

/**
 * An option in full (screen 15, the web's panel): the picture, the name and where, the full price, what you pay, the
 * terms, where it comes from, "Put in the plan", Compare and Shortlist, and "Ask [Name] for".
 */
export function OptionPanel({
  o,
  agentId,
  agentName,
  onClose,
  onAsk,
  onShare,
}: {
  o: ThreadPlanOption;
  agentId: string;
  agentName: string;
  onClose: () => void;
  onAsk: (words: string) => void;
  /** B69.29 — Share on an option shares the plan it belongs to. */
  onShare?: (plan: Plan) => void;
}) {
  const [comparing, setComparing] = useState(false);
  const plan = usePlan(o.plan_id);
  const it = (plan.data?.items ?? []).find((x) => x.id === o.item.id) ?? o.item;
  const choose = useChoose(agentId);
  const qc = useQueryClient();
  const shortlist = useMutation({
    mutationFn: (state: PlanItem["state"]) =>
      agentBankApi.setPlanItem(o.plan_id, it.id, state),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["agent-thread", agentId] }),
        qc.invalidateQueries({ queryKey: PLANS_KEY }),
      ]),
  });
  const others = compareWith(plan.data, it);
  const chosen = it.state === "chosen";
  const sameKindChosen = others
    .filter((x) => x.state === "chosen")
    .map((x) => x.id);
  const error = choose.error ?? shortlist.error;
  return (
    <Dialog
      open
      onClose={onClose}
      position="panel"
      title={comparing ? "Compare" : it.title}
    >
      {comparing ? (
        <CompareView o={{ ...o, item: it }} agentId={agentId} />
      ) : (
        <div className="grid gap-4" data-testid="option-full">
          <Picture it={it} className="h-47.5 rounded-inset" />
          {it.where ? (
            <span className="text-body text-ink-2">{it.where}</span>
          ) : null}
          <span className="grid gap-1">
            <span className="font-display text-pocket-question font-bold text-ink">
              {it.price ? <Price m={it.price} /> : "Pay there"}
            </span>
            <span className="text-body text-ink-2">{stayLine(it)}</span>
          </span>
          <section className="grid gap-1" aria-label="What you pay">
            <Eyebrow>What you pay</Eyebrow>
            <dl className="text-body">
              <Fact term="Total, taxes and fees in">
                {it.price ? <Price m={it.price} /> : "Pay there"}
              </Fact>
            </dl>
          </section>
          <section className="grid gap-1" aria-label="The terms">
            <Eyebrow>The terms</Eyebrow>
            <dl className="text-body">
              <Fact term="Cancelling">
                {it.cancellable_until
                  ? `Free until ${dayMonth(it.cancellable_until)}, ${clock(it.cancellable_until)}`
                  : "No refund"}
              </Fact>
              {it.from ? (
                <Fact term="From">{`${dayMonth(it.from)}, ${clock(it.from)}`}</Fact>
              ) : null}
              {it.to ? (
                <Fact term="Until">{`${dayMonth(it.to)}, ${clock(it.to)}`}</Fact>
              ) : null}
              {it.holds_until ? (
                <Fact term="This price holds until">{`${dayMonth(it.holds_until)}, ${clock(it.holds_until)}`}</Fact>
              ) : null}
            </dl>
          </section>
          <p
            className="flex items-start gap-2 rounded-inset bg-cloud px-3.5 py-2.5 text-body text-ink-2"
            data-testid="option-theirs"
          >
            <span className="mt-0.5 text-ink-3">
              <Icon name="shield" size={16} />
            </span>
            <span>
              From <span className="font-semibold text-ink">{it.source}</span> ·
              Prices and terms are theirs. Talyvor adds nothing to the price
            </span>
          </p>
          {chosen ? (
            <InThePlan />
          ) : (
            <Button
              disabled={choose.isPending}
              onClick={() =>
                choose.mutate({
                  planId: o.plan_id,
                  item: it.id,
                  others: sameKindChosen,
                })
              }
            >
              Put in the plan
            </Button>
          )}
          <div className="grid grid-cols-2 gap-2 wide:grid-cols-3">
            <Button
              variant="secondary"
              disabled={!others.length}
              onClick={() => setComparing(true)}
            >
              Compare
            </Button>
            {onShare && plan.data ? (
              <Button
                variant="secondary"
                onClick={() => plan.data && onShare(plan.data)}
              >
                Share
              </Button>
            ) : null}
            {chosen ? null : (
              <Button
                variant="secondary"
                disabled={shortlist.isPending}
                aria-pressed={it.state === "shortlisted"}
                icon={
                  it.state === "shortlisted" ? (
                    <Icon name="check" size={16} />
                  ) : undefined
                }
                onClick={() =>
                  shortlist.mutate(
                    it.state === "shortlisted" ? "option" : "shortlisted",
                  )
                }
              >
                Shortlist
              </Button>
            )}
          </div>
          {error ? (
            <p role="alert" className="text-caption text-ink">
              {failed(error)}
            </p>
          ) : null}
          <section className="grid gap-2" aria-label={`Ask ${agentName} for`}>
            <Eyebrow>{`Ask ${agentName} for`}</Eyebrow>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["Cheaper", `Find me something cheaper than ${it.title}.`],
                  [
                    "Better rated",
                    `Find me something better rated than ${it.title}.`,
                  ],
                ] as const
              ).map(([pill, words]) => (
                <button
                  key={pill}
                  type="button"
                  onClick={() => onAsk(words)}
                  className={cn(
                    "h-8.5 rounded-pill px-3.5 text-body font-semibold text-ink shadow-edge transition-colors duration-fast hover:bg-cloud",
                    pocketFocusRing,
                  )}
                >
                  {pill}
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </Dialog>
  );
}

const tick = (
  <span className="text-success">
    <Icon name="check" size={15} />
  </span>
);

/** The later of two free-cancelling days is the better one; "" when neither can be cancelled for a refund, or both alike. */
export function betterCancelling(a: PlanItem, b: PlanItem): "a" | "b" | "" {
  const ta = a.cancellable_until
    ? new Date(a.cancellable_until).getTime()
    : -Infinity;
  const tb = b.cancellable_until
    ? new Date(b.cancellable_until).getTime()
    : -Infinity;
  return ta === tb ? "" : ta > tb ? "a" : "b";
}

/**
 * Two side by side (screen 15, compare): a switch for the second, the two cards with the one in the plan ringed, then each
 * fact with a tick on the better value. Choosing here changes the plan.
 */
export function CompareView({
  o,
  agentId,
}: {
  o: ThreadPlanOption;
  agentId: string;
}) {
  const plan = usePlan(o.plan_id);
  const others = compareWith(plan.data, o.item);
  const [second, setSecond] = useState<string | null>(null);
  const b = second ?? others[0]?.id ?? "";
  const cmp = useQuery({
    queryKey: ["plan-compare", o.plan_id, o.item.id, b],
    queryFn: () => agentBankApi.comparePlanItems(o.plan_id, o.item.id, b),
    enabled: b !== "",
  });
  const choose = useChoose(agentId);
  const c = cmp.data;
  const better = c ? betterCancelling(c.a, c.b) : "";
  const side = (which: "a" | "b") => {
    const it = c?.[which];
    if (!it) return null;
    const other = which === "a" ? c.b : c.a;
    const chosen = it.state === "chosen";
    return (
      <div
        data-testid="compare-card"
        data-chosen={chosen ? "true" : undefined}
        className={cn(
          "grid content-start gap-1.5 overflow-hidden rounded-bubble bg-page pb-3 shadow-pocket",
          chosen && "ring-2 ring-ink",
        )}
      >
        <Picture it={it} className="h-24" />
        <span className="px-3 text-reading font-semibold leading-snug text-ink">
          {it.title}
        </span>
        <span className="px-3 font-display text-pocket-dialog font-bold text-ink">
          {it.price ? <Price m={it.price} /> : "Pay there"}
        </span>
        <span className="px-3">
          {chosen ? (
            <InThePlan />
          ) : (
            <Button
              variant="secondary"
              className="h-11 w-full"
              disabled={choose.isPending}
              onClick={() =>
                choose.mutate({
                  planId: o.plan_id,
                  item: it.id,
                  others: other.state === "chosen" ? [other.id] : [],
                })
              }
            >
              Choose
            </Button>
          )}
        </span>
      </div>
    );
  };
  const row = (
    term: string,
    a: React.ReactNode,
    bv: React.ReactNode,
    best: "a" | "b" | "",
  ) => (
    <div
      className="grid gap-1 border-t border-line py-2.5 first:border-t-0"
      data-testid="compare-fact"
    >
      <dt className="text-caption text-ink-2">{term}</dt>
      <dd className="grid grid-cols-2 gap-3 text-body">
        <span
          className={cn(
            "flex items-center gap-1.5",
            best === "a" ? "font-semibold text-ink" : "text-ink-2",
          )}
          data-better={best === "a" ? "true" : undefined}
        >
          {best === "a" ? tick : null}
          {a}
        </span>
        <span
          className={cn(
            "flex items-center gap-1.5",
            best === "b" ? "font-semibold text-ink" : "text-ink-2",
          )}
          data-better={best === "b" ? "true" : undefined}
        >
          {best === "b" ? tick : null}
          {bv}
        </span>
      </dd>
    </div>
  );
  return (
    <div className="grid gap-4" data-testid="compare">
      {others.length > 1 ? (
        <div
          className="flex gap-1.5 overflow-x-auto rounded-pill bg-cloud p-1"
          role="group"
          aria-label="Compare with"
        >
          {others.map((x) =>
            x.id === b ? (
              <span
                key={x.id}
                aria-current="true"
                className="flex h-9.5 shrink-0 items-center rounded-pill bg-primary px-4 text-body font-semibold text-on-primary"
              >
                {x.title}
              </span>
            ) : (
              <button
                key={x.id}
                type="button"
                onClick={() => setSecond(x.id)}
                className={cn(
                  "h-9.5 shrink-0 rounded-pill px-4 text-body font-semibold text-ink transition-colors duration-fast hover:bg-cloud-2",
                  pocketFocusRing,
                )}
              >
                {x.title}
              </button>
            ),
          )}
        </div>
      ) : null}
      {cmp.isError ? (
        <p role="alert" className="text-body text-ink-2">
          {isSessionExpired(cmp.error)
            ? "These can’t be compared until you sign in again."
            : "These could not be compared just now."}
        </p>
      ) : !c ? null : (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            {side("a")}
            {side("b")}
          </div>
          <dl className="rounded-inset bg-cloud px-3.5">
            {row(
              "Total, taxes and fees in",
              c.a.price ? <Price m={c.a.price} /> : "Pay there",
              c.b.price ? <Price m={c.b.price} /> : "Pay there",
              c.cheaper,
            )}
            {row(
              "Cancelling",
              c.a.cancellable_until
                ? `Free until ${dayMonth(c.a.cancellable_until)}`
                : "No refund",
              c.b.cancellable_until
                ? `Free until ${dayMonth(c.b.cancellable_until)}`
                : "No refund",
              better,
            )}
            {row("From", c.a.source, c.b.source, "")}
          </dl>
        </>
      )}
      {choose.isError ? (
        <p role="alert" className="text-caption text-ink">
          {failed(choose.error)}
        </p>
      ) : null}
    </div>
  );
}

/** What the + adds to the next message: a photo or PDF already kept by Lens, or a link. */
export type Added =
  | { kind: "file"; attachment: ThreadAttachment; name: string }
  | { kind: "link"; url: string };

const JPEG_DROPS = new Set([0xe1, 0xed, 0xfe]); // APP1 (EXIF, GPS, XMP), APP13 (IPTC), COM
const PNG_DROPS = new Set(["eXIf", "tEXt", "iTXt", "zTXt", "tIME"]);

/**
 * A photo's bytes without the parts that carry where and when it was taken (EXIF, GPS, XMP, IPTC and comments), for a JPEG
 * or a PNG; any other bytes as they are, which Lens strips on arrival (B69.5). The picture itself is untouched.
 */
export function withoutMetadata(b: Uint8Array): Uint8Array {
  if (b[0] === 0xff && b[1] === 0xd8) {
    const out: number[] = [0xff, 0xd8];
    let i = 2;
    while (i + 4 <= b.length && b[i] === 0xff) {
      const m = b[i + 1];
      if (m === 0xda) break; // the picture's own data runs from here to the end
      const len = (b[i + 2] << 8) | b[i + 3];
      if (!JPEG_DROPS.has(m))
        for (let k = i; k < i + 2 + len && k < b.length; k++) out.push(b[k]);
      i += 2 + len;
    }
    const rest = b.subarray(i);
    const kept = new Uint8Array(out.length + rest.length);
    kept.set(out);
    kept.set(rest, out.length);
    return kept;
  }
  if (
    b.length > 8 &&
    b[0] === 0x89 &&
    b[1] === 0x50 &&
    b[2] === 0x4e &&
    b[3] === 0x47
  ) {
    const parts: Uint8Array[] = [b.subarray(0, 8)];
    let i = 8;
    while (i + 12 <= b.length) {
      const len =
        ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
      const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
      const end = Math.min(b.length, i + 12 + len);
      if (!PNG_DROPS.has(type)) parts.push(b.subarray(i, end));
      i = end;
    }
    const kept = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      kept.set(p, at);
      at += p.length;
    }
    return kept;
  }
  return b;
}

function bytesOf(file: Blob): Promise<Uint8Array> {
  return new Promise((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => bad(r.error);
    r.readAsArrayBuffer(file);
  });
}

/**
 * The + sheet, "Add to this chat" (CHAT-DESIGN.md section 9): its first line, a photo or a screenshot, a file, a link,
 * and its locked last line. A photo or PDF is kept by Lens as it is chosen; it goes to the agent with the next message.
 */
export function AddSheet({
  open,
  onClose,
  agentId,
  agentName,
  room,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  agentId: string;
  agentName: string;
  room: number;
  onAdded: (a: Added) => void;
}) {
  const photo = useRef<HTMLInputElement | null>(null);
  const file = useRef<HTMLInputElement | null>(null);
  const [linking, setLinking] = useState(false);
  const [link, setLink] = useState("");
  const upload = useMutation({
    mutationFn: async (f: File) => {
      const bytes = f.type.startsWith("image/")
        ? withoutMetadata(await bytesOf(f))
        : await bytesOf(f);
      return agentBankApi.attach(
        agentId,
        new Blob([bytes as BlobPart], { type: f.type }),
      );
    },
    onSuccess: (attachment, f) => {
      onAdded({ kind: "file", attachment, name: f.name });
      onClose();
    },
  });
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) upload.mutate(f);
  };
  const url = link.trim();
  const linkOK = /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url);
  const full = room <= 0;
  const row = cn(
    "flex min-h-16 w-full items-center gap-3 rounded-inset px-2 py-2 text-left transition-colors duration-fast hover:bg-cloud disabled:opacity-50",
    pocketFocusRing,
  );
  const choice = (icon: IconName, title: string, line: string) => (
    <>
      <span className="grid size-11 shrink-0 place-items-center rounded-pill bg-cloud-2 text-ink">
        <Icon name={icon} size={20} />
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="font-semibold text-ink">{title}</span>
        <span className="text-body text-ink-3">{line}</span>
      </span>
    </>
  );
  return (
    <Dialog open={open} onClose={onClose} title="Add to this chat">
      <div className="grid gap-3" data-testid="add-sheet">
        <p
          className="flex items-start gap-2 text-body text-ink-2"
          data-testid="add-first-line"
        >
          <span className="mt-0.5 shrink-0 text-ink-3">
            <Icon name="eye" size={15} />
          </span>
          <span>{addFirstLine(agentName)}</span>
        </p>
        <div className="grid gap-1">
          <button
            type="button"
            className={row}
            disabled={full || upload.isPending}
            onClick={() => photo.current?.click()}
          >
            {choice(
              "scan",
              "A photo or a screenshot",
              "JPEG, PNG, HEIC or WebP, up to 10 MB",
            )}
          </button>
          <button
            type="button"
            className={row}
            disabled={full || upload.isPending}
            onClick={() => file.current?.click()}
          >
            {choice("doc", "A file", "A PDF, up to 10 MB")}
          </button>
          <button
            type="button"
            className={row}
            disabled={full}
            onClick={() => setLinking(true)}
          >
            {choice("globe", "A link", "A web address")}
          </button>
        </div>
        <input
          ref={photo}
          type="file"
          accept={PHOTO_TYPES}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          data-testid="add-photo"
          onChange={pick}
        />
        <input
          ref={file}
          type="file"
          accept={FILE_TYPES}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          data-testid="add-file"
          onChange={pick}
        />
        {linking ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!linkOK) return;
              onAdded({ kind: "link", url });
              setLink("");
              setLinking(false);
              onClose();
            }}
          >
            <Input
              autoFocus
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://"
              aria-label="The link"
              className="min-w-0 flex-1"
              maxLength={2000}
            />
            <Button type="submit" disabled={!linkOK}>
              Add
            </Button>
          </form>
        ) : null}
        {full ? (
          <p className="text-caption text-ink-2">{`A message holds ${ADDED_MAX} at most. Send this one first.`}</p>
        ) : null}
        {upload.isError ? (
          <p role="alert" className="text-caption text-ink">
            {isSessionExpired(upload.error)
              ? "Not added. Sign in again, then try once more."
              : (upload.error as { sentence?: string }).sentence ||
                "Not added. You can try again."}
          </p>
        ) : null}
        <p
          className="flex items-start gap-2 border-t border-line pt-3 text-caption text-ink-2"
          data-testid="add-last-line"
        >
          <span className="mt-0.5 shrink-0 text-ink-3">
            <Icon name="lock" size={14} />
          </span>
          <span>{addLastLine(agentName)}</span>
        </p>
      </div>
    </Dialog>
  );
}

/** What waits to go with the next message, above the message box, each with its x. */
export function AddedRow({
  added,
  onRemove,
}: {
  added: Added[];
  onRemove: (i: number) => void;
}) {
  if (!added.length) return null;
  return (
    <ul
      className="flex flex-wrap gap-2"
      aria-label="Added to this message"
      data-testid="added"
    >
      {added.map((a, i) => (
        <li
          key={a.kind === "link" ? `l:${a.url}:${i}` : a.attachment.id}
          className="flex h-8.5 max-w-60 items-center gap-1.5 rounded-pill bg-cloud pl-3 pr-1 text-body text-ink shadow-edge"
        >
          <Icon
            name={
              a.kind === "link"
                ? "globe"
                : a.attachment.kind === "pdf"
                  ? "doc"
                  : "scan"
            }
            size={14}
          />
          <span className="truncate">{a.kind === "link" ? a.url : a.name}</span>
          <button
            type="button"
            aria-label="Take it out"
            onClick={() => onRemove(i)}
            className={cn(
              "grid size-7 place-items-center rounded-pill transition-colors duration-fast hover:bg-cloud-2",
              pocketFocusRing,
            )}
          >
            <Icon name="x" size={14} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** A message's photos, PDFs and links, on top of its words in the bubble. */
export function Attachments({
  agentId,
  list,
  mine,
}: {
  agentId: string;
  list: ThreadAttachment[];
  mine: boolean;
}) {
  return (
    <span className="grid gap-1.5" data-testid="bubble-attachments">
      {list.map((a) =>
        a.kind === "photo" ? (
          <img
            key={a.id}
            src={agentBankApi.attachmentFile(agentId, a.id)}
            alt="Your photo"
            className="h-33 w-full rounded-control object-cover"
            data-testid="bubble-photo"
          />
        ) : a.kind === "pdf" ? (
          <a
            key={a.id}
            href={agentBankApi.attachmentFile(agentId, a.id)}
            download
            className={cn(inlineLink, "flex items-center gap-2 font-semibold")}
          >
            <Icon name="doc" size={16} />
            PDF
          </a>
        ) : (
          <a
            key={a.id}
            href={a.url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className={cn(
              inlineLink,
              "flex min-w-0 items-center gap-2",
              mine ? "text-on-primary" : "text-ink",
            )}
          >
            <Icon name="globe" size={16} />
            <span className="truncate">{a.url}</span>
          </a>
        ),
      )}
    </span>
  );
}
