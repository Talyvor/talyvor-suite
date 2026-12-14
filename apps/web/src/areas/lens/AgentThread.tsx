import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import {
  Button,
  Chip,
  Dialog,
  Eyebrow,
  Icon,
  type IconName,
  Input,
  Money,
  Shapes,
  moneyMoved,
  pocketFocusRing,
  showSnack,
} from "@talyvor/ui/pocket";
import { cn, playSound } from "@talyvor/ui";
import { useAuthMeReader } from "../../lib/authMe";
import { isSessionExpired } from "../../lib/productState";
import {
  APPROVALS_KEY,
  BOOK_KEY,
  OnThePhone,
  rulesKey,
  useKeys,
} from "./AgentBank";
import { AgentFace } from "./AgentFace";
import { ServiceCard, serviceCurrency } from "./AgentServices";
import { AgentFundingDialog } from "./AgentFunding";
import { agentCardTo } from "./AgentProfile";
import { summaryKey } from "./AgentPage";
import { decideApproval, expiresText, refusal } from "./ApprovalSheet";
import { approvalSheetTo } from "./ApprovalSheet";
import { CHATS_KEY } from "./ChatsPage";
import { PlanShareSheet } from "./PlanShare";
import { TicketsPanel } from "./TravelDetails";
import {
  TripProtectionCard,
  bookings,
  declineUnsigned,
  needsProtection,
  partOfApproval,
  partVoided,
  planAsked,
  planLive,
  planOfRequest,
  planVoided,
} from "./PlanBooking";
import {
  ADDED_MAX,
  AddSheet,
  type Added,
  AddedRow,
  Attachments,
  OptionPanel,
  OptionStrip,
  PLANS_KEY,
  PlanCard,
  QuestionsBlock,
  holdsUntil,
  stripRows,
} from "./ThreadServices";
import {
  type AgentSummary,
  type ThreadBy,
  type ThreadItem,
  type ThreadMessage,
  type ThreadMoney,
  type ThreadPage,
  type Plan,
  type ThreadPlanOption,
  type ThreadRequest,
  agentBankApi,
} from "./agentBankApi";

// AgentThread.tsx — B68.9: a chat with an agent on the web (talyvor-chat CHAT-DESIGN.md section 3, screen 2), beside the
// chat list. The header: the agent's face, its name, the "AI agent" label and "[job] · [balance]", the balance rolling
// as it changes; pressing it opens the agent card (B68.11), and Money and Rules and card sit on the right. The thread is Lens's
// timeline (GET /api/agents/{id}/thread, B68.4 through B68.6), oldest first, after the first line, which is always first.
// What the owner and the agent write are bubbles; a receipt and a decision are solid cards drawn from Lens's own
// records, never bubbles. A request waiting is its request card (B68.10): Approve and Decline make today's approval
// sheet's own call (decideApproval), signed with the passkey exactly as the sheet signs it. The composer's money button opens "[Name]'s money", whose entries open today's sheets and
// pages; the message box posts to /api/agents/{id}/messages and the agent's reply shows when it lands. Opening the chat
// marks it read. Writing moves no money. B69.27: the options an agent found and the plan it made are solid cards drawn
// from Lens's records (ThreadServices.tsx), and the + beside the message box adds a photo, a PDF or a link.

export const threadKey = (id: string) => ["agent-thread", id] as const;

/** The agent's reply is looked for this often after a message is sent, for at most REPLY_WAIT_MS. */
export const REPLY_POLL_MS = 2_500;
export const REPLY_WAIT_MS = 90_000;

/** The first line of an agent's chat, always first (CHAT-DESIGN.md section 4, approved). */
export const firstLine = (name: string) =>
  `${name} is an AI agent. Talyvor’s agent service and the company that runs its AI read what you write here.`;

/** An amount of the thread's, in its currency: LXC in µLXC, every other in minor units. */
function Amount({ m }: { m: ThreadMoney }) {
  return m.currency === "LXC" ? (
    <Money ulxc={m.minor} />
  ) : (
    <Money minor={m.minor} currency={m.currency} />
  );
}

/** The signs of the currencies an agent holds, for the money button. */
const SIGNS: Record<string, string> = { EUR: "€", GBP: "£", USD: "$" };

/** The agent's currency sign, in display type on the money button ("€"); the code where there is no sign. */
export function currencySign(currency: string): string {
  return SIGNS[currency.toUpperCase()] ?? currency.toUpperCase();
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** A day pill's words: "Today", "Yesterday", or the date ("12 Nov"). */
export function dayPill(at: string, now: Date = new Date()): string {
  const d = new Date(at);
  if (dayKey(d) === dayKey(now)) return "Today";
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (dayKey(d) === dayKey(y)) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

const clock = (at: string) =>
  new Date(at).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

/** "12 Nov at 14:05", or "today at 09:41". */
function when(at: string, now: Date = new Date()): string {
  const d = new Date(at);
  const day =
    dayKey(d) === dayKey(now)
      ? "today"
      : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return `${day} at ${clock(at)}`;
}

/** What paid a receipt, as its card's small line says it. */
const RAIL: Record<string, string> = {
  card: "Card",
  account: "Account",
  lxc: "Credits",
  marketplace_bill: "Marketplace bill",
};

/** The thread in the order Lens keeps it, with a day pill before the first item of each day. */
export function threadRows(
  items: ThreadItem[],
  now: Date = new Date(),
): ({ day: string; key: string } | { item: ThreadItem; key: string })[] {
  const rows: (
    { day: string; key: string } | { item: ThreadItem; key: string }
  )[] = [];
  let last = "";
  items.forEach((item, i) => {
    const k = dayKey(new Date(item.at));
    if (k !== last) {
      rows.push({ day: dayPill(item.at, now), key: `day:${k}` });
      last = k;
    }
    rows.push({
      item,
      key: `${item.kind}:${item.message?.id ?? item.request?.approval_id ?? item.receipt?.id ?? item.plan?.id ?? item.option?.item.id ?? item.service?.id ?? item.questions?.id ?? i}:${i}`,
    });
  });
  return rows;
}

/** The owner's message waiting for the agent's reply: answered once an agent message comes after it, or Lens stopped it. */
export function answered(items: ThreadItem[], sent: string): boolean {
  const at = items.findIndex(
    (it) => it.kind === "message" && it.message?.id === sent,
  );
  if (at < 0) return false;
  if (items[at].message?.stopped) return true;
  return items
    .slice(at + 1)
    .some((it) => it.kind === "message" && it.message?.author === "agent");
}

/** After a decision on `approval`: settled once Lens draws it decided and the agent's words or a receipt follow it. */
export function afterDecision(items: ThreadItem[], approval: string): boolean {
  const at = items.findIndex(
    (it) => it.kind === "decision" && it.request?.approval_id === approval,
  );
  if (at < 0) return false;
  return items
    .slice(at + 1)
    .some(
      (it) =>
        it.kind === "receipt" ||
        (it.kind === "message" && it.message?.author === "agent"),
    );
}

function FirstLine({ name }: { name: string }) {
  return (
    <p
      data-testid="thread-first-line"
      className="mx-auto flex max-w-80 items-start gap-2 rounded-card-tight bg-cloud px-3.5 py-2.5 text-center text-caption text-ink-2 shadow-edge"
    >
      <span className="mt-0.5 shrink-0 text-ink-3">
        <Icon name="eye" size={15} />
      </span>
      <span>{firstLine(name)}</span>
    </p>
  );
}

function DayPill({ day }: { day: string }) {
  return (
    <p
      data-testid="thread-day"
      className="mx-auto rounded-pill bg-cloud px-3 py-1 text-micro font-semibold text-ink-2 shadow-edge"
    >
      {day}
    </p>
  );
}

function Bubble({ m, agentId }: { m: ThreadMessage; agentId: string }) {
  const mine = m.author === "owner";
  return (
    <div
      data-testid="thread-bubble-row"
      className={cn(
        "grid max-w-130 gap-1",
        mine ? "ml-10 justify-self-end" : "mr-10 justify-self-start",
      )}
    >
      <div
        data-testid="thread-bubble"
        data-author={m.author}
        className={cn(
          "grid gap-1 rounded-bubble px-4 py-2.5 text-reading",
          mine
            ? "rounded-br-tick bg-primary text-on-primary"
            : "rounded-bl-tick bg-cloud text-ink shadow-edge",
        )}
      >
        {m.attachments?.length ? (
          <Attachments agentId={agentId} list={m.attachments} mine={mine} />
        ) : null}
        {m.body ? (
          <p className="whitespace-pre-wrap break-words">{m.body}</p>
        ) : null}
        <span
          className={cn(
            "justify-self-end font-figure text-micro",
            mine ? "text-on-primary opacity-75" : "text-ink-3",
          )}
        >
          {clock(m.created_at)}
          {mine ? (
            <span aria-label="Sent" className="ml-1 inline-flex align-middle">
              <Icon name="check" size={13} />
            </span>
          ) : null}
        </span>
      </div>
      {m.stopped ? (
        <p
          data-testid="thread-stopped"
          className="justify-self-end text-caption text-ink-2"
        >
          {m.stopped}
        </p>
      ) : null}
    </div>
  );
}

/** Whose yes it was, in a card's words: "you" when it is the person signed in. */
function byYou(
  by: ThreadBy | null | undefined,
  me: string | undefined,
): boolean {
  return (
    !!by &&
    (by.kind === "owner" || by.kind === "role") &&
    !!me &&
    by.user_id === me
  );
}

/** The solid card frame money is drawn in: never a bubble. */
function Solid({
  children,
  testid,
  wide,
}: {
  children: React.ReactNode;
  testid: string;
  wide: "receipt" | "request";
}) {
  return (
    <div
      data-testid={testid}
      data-solid="true"
      className={cn(
        "grid w-full justify-self-start gap-2 rounded-solid bg-page p-4 shadow-pocket",
        wide === "receipt"
          ? "max-w-79.5 wide:max-w-90"
          : "max-w-85 wide:max-w-95",
      )}
    >
      {children}
    </div>
  );
}

function Receipt({
  item,
  agentId,
  agentName,
  me,
}: {
  item: ThreadItem;
  agentId: string;
  agentName: string;
  me: string | undefined;
}) {
  const r = item.receipt;
  const location = useLocation();
  if (!r) return null;
  // Open: a payment its owner approved opens the approval it used, which shows the payment and its proof (today's
  // sheet); one inside its rules opens the agent's page, whose statement lists it.
  const open =
    r.approved && r.approval_id
      ? approvalSheetTo(location, r.approval_id)
      : `/agents/${encodeURIComponent(agentId)}`;
  return (
    <Solid testid="thread-receipt" wide="receipt">
      <span className="flex items-center gap-2">
        <span className="text-ink-3">
          <Icon name="invoices" size={16} />
        </span>
        <Eyebrow className="flex-1">Receipt</Eyebrow>
        <Chip tone="good" dot>
          Paid
        </Chip>
      </span>
      <span className="font-display text-pocket-question font-bold leading-none text-ink">
        <Amount m={r.amount} />
      </span>
      <span className="text-reading text-ink-2">
        to <span className="font-semibold text-ink">{r.payee.name}</span>
      </span>
      <span className="text-body text-ink-3">{`${RAIL[r.rail] ?? "Payment"} · ${when(item.at)}`}</span>
      <span className="mt-1 flex items-center gap-2 border-t border-dashed border-line pt-2.5 text-body">
        <span className="text-ink-3">
          <Icon name="check" size={16} />
        </span>
        <span className="flex-1 text-ink">
          {r.approved
            ? byYou(r.by, me)
              ? "Approved by you"
              : "Approved"
            : `Inside ${agentName}’s rules`}
        </span>
        <Link
          to={open}
          data-testid="thread-receipt-open"
          className={cn(
            "inline-flex items-center gap-1 font-semibold text-ink",
            pocketFocusRing,
          )}
        >
          Open
          <Icon name="chev" size={14} />
        </Link>
      </span>
    </Solid>
  );
}

/** Why a request asks, in the card's words: the approval sheet's facts, from the rule Lens kept. */
function whyAsking(q: ThreadRequest): React.ReactNode {
  if (q.rule === "second_approver") return "Over the second approver line";
  if (q.asks_above)
    return (
      <>
        Above its <Amount m={q.asks_above} /> limit
      </>
    );
  if (q.rule === "quiet_hours") return "Started in its quiet hours";
  if (q.rule === "payee_country") return "Its payee’s country";
  if (q.rule === "payee_currency") return "The currency its payee is paid in";
  return null;
}

/** True once `at` has passed, and again when it passes while the card is on screen. */
function usePast(at: string | null): boolean {
  const end = at ? new Date(at).getTime() : Infinity;
  const [past, setPast] = useState(() => Date.now() >= end);
  useEffect(() => {
    if (past || end === Infinity) return;
    const t = setTimeout(
      () => setPast(true),
      Math.min(end - Date.now(), 2 ** 31 - 1),
    );
    return () => clearTimeout(t);
  }, [end, past]);
  return past;
}

/**
 * B68.10 — a request waiting, as its solid card (CHAT-DESIGN.md section 3, "A request"): the tangerine band, "[Name]
 * wants to pay", the amount, the payee, why it asks and what is left this month after, then Decline and Approve. Both
 * make the approval sheet's own call (decideApproval), signed with the passkey exactly when the sheet signs it, and are
 * held exactly when the sheet holds its buttons. A press sends once. Once Lens has the decision, the thread draws it as
 * its decision card. A request past its end says it expired, with no buttons.
 */
function RequestCard({
  item,
  agentId,
  agentName,
  onDecided,
}: {
  item: ThreadItem;
  agentId: string;
  agentName: string;
  onDecided: (approval: string) => void;
}) {
  const q = item.request;
  const qc = useQueryClient();
  const keys = useKeys();
  const sent = useRef(false);
  const expired = usePast(q?.expires_at ?? null);
  // B69.32 — a plan's request (Lens B69.9) or a part's (B69.6): what it names is read from Lens's approvals and plans.
  const planId = q ? planOfRequest(q) : null;
  const approvals = useQuery({ queryKey: APPROVALS_KEY, queryFn: agentBankApi.approvals, enabled: !!q });
  const plans = useQuery({ queryKey: PLANS_KEY, queryFn: agentBankApi.plans, enabled: !!q });
  const approval = (approvals.data?.approvals ?? []).find((a) => a.id === q?.approval_id);
  const shown = planId ? (approval?.plan ?? null) : null;
  const part = approval && !planId ? partOfApproval(approval, plans.data?.plans ?? []) : null;
  const plan = planId ? (plans.data?.plans ?? []).find((p) => p.id === planId) : part?.plan;
  const booking = !!planId || !!part;
  // Until both are read, a plan's card holds its buttons: it is never approved before it is known to stand.
  const reading = !!planId && (approvals.isPending || plans.isPending);
  const voided =
    !!planId && !reading
      ? !shown || planVoided(shown, plan)
      : !!part && partVoided(part.item, q!.amount);
  const holds = plan ? holdsUntil(planLive(plan).filter((i) => i.state === "chosen")) : null;
  const decide = useMutation({
    mutationFn: (decision: "approve" | "deny") =>
      booking && decision === "deny"
        ? declineUnsigned(q!.approval_id, keys.signed)
        : decideApproval(q!.approval_id, decision, keys.signed),
    onSuccess: (_, decision) => {
      playSound(decision === "approve" ? "approved" : "declined");
      if (decision === "approve") moneyMoved("in");
      onDecided(q!.approval_id);
    },
    onError: () => {
      sent.current = false;
      playSound("refused");
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: threadKey(agentId) }),
        qc.invalidateQueries({ queryKey: APPROVALS_KEY }),
        qc.invalidateQueries({ queryKey: BOOK_KEY }),
        qc.invalidateQueries({ queryKey: CHATS_KEY }),
      ]),
  });
  if (!q) return null;
  const press = (decision: "approve" | "deny") => {
    if (sent.current) return;
    sent.current = true;
    decide.mutate(decision);
  };
  const uses = q.payee?.kind === "listing" || (!q.payee && !!q.model);
  const to = q.payee?.name
    ? `to ${q.payee.name}`
    : q.model
      ? `for ${q.model}`
      : "";
  const why = whyAsking(q);
  const decides = !keys.onlyThePhone && !keys.noLiveKey;
  const held = keys.hold || reading || decide.isPending || decide.isSuccess;
  const head = planId
    ? `${agentName} wants to book this plan`
    : part
      ? `${agentName} wants to book part of this plan`
      : `${agentName} wants to ${uses ? "use" : "pay"}`;
  // B57.277 — as screen 12 draws it: "to <plan> · 3 bookings", the plan's name in ink; a part names the payee it pays.
  const what = planId ? (
    shown ? (
      <>
        to <b className="font-semibold text-ink">{shown.title}</b>
        {` · ${bookings((shown.items ?? []).length)}`}
      </>
    ) : (
      ""
    )
  ) : part ? (
    <>
      to <b className="font-semibold text-ink">{part.plan.title}</b>
      {` · ${part.item.title}${q.payee?.name ? ` at ${q.payee.name}` : ""}`}
    </>
  ) : (
    to
  );
  const only = planId ? "This approves this plan only." : part ? "This approves this part only." : "This approves this payment only.";
  return (
    <div
      data-testid="thread-request"
      data-solid="true"
      data-plan={planId ?? undefined}
      data-voided={voided ? "true" : undefined}
      data-expired={expired ? "true" : undefined}
      className="grid w-full max-w-85 justify-self-start rounded-solid bg-page shadow-pocket wide:max-w-95"
    >
      {/* The band's words are #111216 in both themes: ink, read in the light theme. Pocket's planes carry words on
          tangerine's tint, so the band is the tint with tangerine's dot (FOUND.md: solid tangerine has no plane for words). */}
      {expired ? (
        <span
          data-theme="light"
          className="flex h-8.5 items-center gap-2 rounded-t-solid bg-cloud-2 px-4 text-caption font-semibold text-ink"
        >
          <span className="flex-1">Expired</span>
        </span>
      ) : (
        <span
          data-theme="light"
          data-tangerine="your-move"
          className="flex h-8.5 items-center gap-2 rounded-t-solid bg-tangerine-50 px-4 text-caption font-semibold text-ink"
        >
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-pill bg-tangerine"
          />
          <span className="flex-1">Needs your yes</span>
          {booking && holds ? (
            <span className="font-figure" data-testid="request-holds">{`Prices hold until ${clock(holds)}`}</span>
          ) : q.expires_at ? (
            <span className="font-figure">
              Expires{" "}
              {expiresText(q.expires_at).replace(/^[TY]/, (c) =>
                c.toLowerCase(),
              )}
            </span>
          ) : null}
        </span>
      )}
      <div className="grid gap-2 p-4">
        <span className="font-semibold text-ink">{head}</span>
        <span className="font-display text-pocket-balance-sm font-bold leading-none text-ink">
          <Amount m={q.amount} />
        </span>
        {what ? <span className="text-reading text-ink-2" data-testid="request-what">{what}</span> : null}
        {why || q.left_this_month_after ? (
          <dl className="grid gap-1.5 border-t border-dashed border-line pt-2.5 text-body">
            {why ? (
              <div className="flex justify-between gap-3">
                <dt className="text-ink-3">Why it’s asking</dt>
                <dd className="text-right text-ink">{why}</dd>
              </div>
            ) : null}
            {q.left_this_month_after ? (
              <div className="flex justify-between gap-3">
                <dt className="text-ink-3">Left this month after</dt>
                <dd className="font-figure text-right text-ink">
                  <Amount m={q.left_this_month_after} />
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        {expired ? (
          <p
            className="text-body text-ink-2"
            data-testid="thread-request-expired"
          >
            This request expired, so nothing was sent. If {agentName} asks
            again, it waits for you again.
          </p>
        ) : voided ? (
          <p className="text-body text-ink-2" data-testid="thread-request-voided">
            {`The plan changed after ${agentName} asked, so this request no longer stands and nothing was booked. ${agentName} asks again with the new plan.`}
          </p>
        ) : !decides ? (
          <OnThePhone>
            Approve this on your phone: it is waiting in Talyvor there.
          </OnThePhone>
        ) : (
          <>
            {decide.isError ? (
              <p role="alert" className="text-body text-ink">
                {refusal(decide.error)}
              </p>
            ) : null}
            <div className="mt-1 grid grid-cols-5 gap-2.5">
              <Button
                variant="secondary"
                className="col-span-2 h-12"
                disabled={held}
                onClick={() => press("deny")}
              >
                Decline
              </Button>
              <Button
                className="col-span-3 h-12"
                disabled={held}
                onClick={() => press("approve")}
                icon={keys.signed ? <Icon name="key" size={18} /> : undefined}
              >
                Approve
              </Button>
            </div>
            <p className="text-caption text-ink-3">
              {keys.signed ? `Your passkey confirms it. ${only}` : only}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function Decision({ item, me }: { item: ThreadItem; me: string | undefined }) {
  const q = item.request;
  if (!q) return null;
  const you = byYou(q.by, me);
  const [head, chip, tone] =
    q.outcome === "approved"
      ? [you ? "Approved by you" : "Approved", "Approved", "good" as const]
      : q.outcome === "declined"
        ? [you ? "Declined by you" : "Declined", "Declined", "bad" as const]
        : ["Expired", "Expired", "plain" as const];
  const to = q.payee?.name
    ? ` to ${q.payee.name}`
    : q.model
      ? ` for ${q.model}`
      : "";
  const after =
    q.outcome === "approved" && q.decided_at
      ? ` · ${when(q.decided_at)}`
      : " · Nothing was sent";
  return (
    <Solid testid="thread-decision" wide="request">
      <span className="flex items-center gap-2">
        <Eyebrow className="flex-1">{head}</Eyebrow>
        <Chip tone={tone} dot>
          {chip}
        </Chip>
      </span>
      <span className="text-body text-ink">
        <span className="font-semibold">
          <Amount m={q.amount} />
        </span>
        {to}
        {after}
      </span>
    </Solid>
  );
}

/** "[Name]'s money": Add money, Take back, Change a limit and Pause, each opening today's sheets and pages unchanged. */
function MoneySheet({
  s,
  open,
  onClose,
  currency,
}: {
  s: AgentSummary;
  open: boolean;
  onClose: () => void;
  currency?: string;
}) {
  const { agent } = s;
  const qc = useQueryClient();
  const [moving, setMoving] = useState<"to_agent" | "to_company" | null>(null);
  const rules = useQuery({
    queryKey: rulesKey(agent.id),
    queryFn: () => agentBankApi.rules(agent.id),
    enabled: open,
  });
  const account = pickAccount(s);
  const pause = useMutation({
    mutationFn: () => agentBankApi.pause(agent.id, "paused from its chat"),
    onSuccess: () => {
      playSound("pause");
      showSnack({
        title: `${agent.name} is paused`,
        line: "Talyvor refuses its next request or payment until you resume it.",
      });
      onClose();
    },
    onSettled: () => qc.invalidateQueries({ queryKey: BOOK_KEY }),
  });
  const live = !agent.archived_at;
  const row = cn(
    "flex min-h-16 w-full items-center gap-3 rounded-inset px-2 py-2 text-left transition-colors duration-fast hover:bg-cloud",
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
      <Icon name="chev" size={16} />
    </>
  );
  const above = rules.data?.approval_above_ulxc ?? 0;
  return (
    <>
      <Dialog
        open={open && moving === null}
        onClose={onClose}
        title={`${agent.name}’s money`}
      >
        <div className="grid gap-3" data-testid="thread-money-sheet">
          {account ? (
            <p className="text-body text-ink-2">
              {agent.name} holds{" "}
              <Money
                minor={account.balance_minor}
                currency={account.currency}
              />
              {above > 0 ? (
                <>
                  {" "}
                  and pays up to <Money ulxc={above} /> on its own.
                </>
              ) : (
                "."
              )}
            </p>
          ) : null}
          <div className="grid gap-1">
            {live ? (
              <button
                type="button"
                className={row}
                onClick={() => setMoving("to_agent")}
              >
                {choice("plus", "Add money", "From your account")}
              </button>
            ) : null}
            {live ? (
              <button
                type="button"
                className={row}
                onClick={() => setMoving("to_company")}
              >
                {choice("arrow", "Take back", "Into your account")}
              </button>
            ) : null}
            <Link
              to={`/agents/${encodeURIComponent(agent.id)}/rules`}
              className={row}
              onClick={onClose}
            >
              {choice(
                "sheet",
                "Change a limit",
                "Per payment, per day, per month",
              )}
            </Link>
            {live && !agent.paused_at ? (
              <button
                type="button"
                className={row}
                disabled={pause.isPending}
                onClick={() => pause.mutate()}
              >
                {choice(
                  "pause",
                  `Pause ${agent.name}`,
                  "It pays nothing until you resume it",
                )}
              </button>
            ) : null}
          </div>
          {pause.isError ? (
            <p role="alert" className="text-caption text-ink">
              {isSessionExpired(pause.error)
                ? `${agent.name} is still running. Sign in again, then try once more.`
                : `${agent.name} is still running. You can try again.`}
            </p>
          ) : null}
        </div>
      </Dialog>
      {moving ? (
        <AgentFundingDialog
          agent={agent}
          direction={moving}
          currency={currency}
          onClose={() => {
            setMoving(null);
            onClose();
          }}
        />
      ) : null}
    </>
  );
}

/** The account the header's balance and the money button's sign are in: its rules' currency, else its first. */
function pickAccount(s: AgentSummary) {
  const accounts = s.currency_accounts ?? [];
  return (
    accounts.find((a) => a.currency === s.agent.fiat_currency) ??
    accounts[0] ??
    null
  );
}

function Header({ s, onMoney }: { s: AgentSummary; onMoney: () => void }) {
  const { agent } = s;
  const account = pickAccount(s);
  const paused = !!agent.paused_at || !!s.all_paused_at;
  const job = paused ? "Paused" : agent.description?.trim() || "";
  const page = `/agents/${encodeURIComponent(agent.id)}`;
  return (
    <div
      className="flex min-h-14.5 flex-wrap items-center gap-3"
      data-testid="thread-header"
    >
      <Link
        to={agentCardTo(agent.id)}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-3 rounded-control",
          pocketFocusRing,
        )}
        data-testid="thread-agent"
      >
        <AgentFace agent={agent} size={44} />
        <span className="grid min-w-0 gap-0.5">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-display text-head font-bold text-ink">
              {agent.name}
            </span>
            <span
              data-testid="chat-label"
              className="inline-flex h-5 shrink-0 items-center gap-1 rounded-pill px-1.5 text-caption text-ink-2 shadow-edge"
            >
              <Icon name="agents" size={13} />
              AI agent
            </span>
          </span>
          <span
            className="truncate text-body text-ink-2"
            data-testid="thread-agent-line"
          >
            {job}
            {job && account ? " · " : null}
            {account ? (
              <Money
                minor={account.balance_minor}
                currency={account.currency}
              />
            ) : null}
          </span>
        </span>
      </Link>
      {/* The web adds Money and Rules and card; on a phone the composer's money button is the way in. */}
      <div className="hidden shrink-0 gap-2 wide:flex">
        <Button
          variant="secondary"
          onClick={onMoney}
          icon={
            <span className="font-display font-bold">
              {currencySign(account?.currency ?? agent.fiat_currency ?? "EUR")}
            </span>
          }
        >
          Money
        </Button>
        <Button variant="secondary" asChild>
          <Link to={page} className="inline-flex items-center gap-2">
            <Icon name="sheet" size={18} />
            Rules and card
          </Link>
        </Button>
      </div>
    </div>
  );
}

function Composer({
  s,
  items,
  onMoney,
  asked,
  onAsked,
}: {
  s: AgentSummary;
  items: ThreadItem[];
  onMoney: () => void;
  /** B69.27 — words an option's "Ask [Name] for" put in the message box. */
  asked: string;
  onAsked: () => void;
}) {
  const { agent } = s;
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [waitingFor, setWaitingFor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<Added[]>([]);
  useEffect(() => {
    if (asked === "") return;
    setText(asked);
    onAsked();
  }, [asked, onAsked]);
  const sign = currencySign(
    pickAccount(s)?.currency ?? agent.fiat_currency ?? "EUR",
  );
  const write = useMutation({
    mutationFn: (body: string) =>
      !added.length
        ? agentBankApi.writeToAgent(agent.id, body)
        : agentBankApi.writeToAgent(agent.id, body, {
            attachments: added.flatMap((a) =>
              a.kind === "file" ? [a.attachment.id] : [],
            ),
            links: added.flatMap((a) => (a.kind === "link" ? [a.url] : [])),
          }),
    onSuccess: (m) => {
      setText("");
      setAdded([]);
      setWaitingFor(m.id);
      void qc.invalidateQueries({ queryKey: threadKey(agent.id) });
    },
  });
  // Look for the agent's reply while it is being written, then stop: once it lands, or after REPLY_WAIT_MS.
  const replied = waitingFor !== null && answered(items, waitingFor);
  useEffect(() => {
    if (waitingFor === null || replied) return;
    const tick = setInterval(
      () => void qc.invalidateQueries({ queryKey: threadKey(agent.id) }),
      REPLY_POLL_MS,
    );
    return () => clearInterval(tick);
  }, [waitingFor, replied, agent.id, qc]);
  useEffect(() => {
    if (waitingFor === null) return;
    const stop = setTimeout(() => setWaitingFor(null), REPLY_WAIT_MS);
    return () => clearTimeout(stop);
  }, [waitingFor]);
  const body = text.trim();
  const empty = body === "" && !added.length;
  const send = () => {
    if (!empty && !write.isPending) write.mutate(body);
  };
  return (
    <div className="grid gap-1.5 pb-3" data-testid="thread-composer">
      <AddedRow
        added={added}
        onRemove={(i) => setAdded(added.filter((_, k) => k !== i))}
      />
      <form
        className="flex items-center gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <button
          type="button"
          aria-label={`${agent.name}’s money`}
          data-testid="thread-money"
          onClick={onMoney}
          className={cn(
            "grid size-13 shrink-0 place-items-center rounded-pill bg-page font-display text-title font-bold text-ink shadow-pocket",
            pocketFocusRing,
          )}
        >
          {sign}
        </button>
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={4000}
          placeholder={`Message ${agent.name}`}
          aria-label={`Message ${agent.name}`}
          className="h-13 min-w-0 flex-1 rounded-pill pl-1.5 pr-1.5"
          lead={
            <button
              type="button"
              aria-label="Add to this chat"
              data-testid="thread-add"
              onClick={() => setAdding(true)}
              className={cn(
                "grid size-11 shrink-0 place-items-center rounded-pill text-ink transition-colors duration-fast hover:bg-cloud",
                pocketFocusRing,
              )}
            >
              <Icon name="plus" size={20} />
            </button>
          }
          unit={
            <button
              type="submit"
              aria-label="Send"
              aria-describedby={empty ? `${agent.id}-send-why` : undefined}
              disabled={empty || write.isPending}
              className={cn(
                "grid size-11 shrink-0 place-items-center rounded-pill bg-primary text-on-primary transition-opacity duration-fast disabled:opacity-40",
                pocketFocusRing,
              )}
            >
              <Icon name="arrow" size={20} className="-rotate-90" />
            </button>
          }
        />
      </form>
      <span id={`${agent.id}-send-why`} className="sr-only">
        Write a message first.
      </span>
      {write.isError ? (
        <p role="alert" className="text-caption text-ink">
          {isSessionExpired(write.error)
            ? "Not sent. Sign in again, then try once more."
            : "Not sent. You can try again."}
        </p>
      ) : null}
      <AddSheet
        open={adding}
        onClose={() => setAdding(false)}
        agentId={agent.id}
        agentName={agent.name}
        room={ADDED_MAX - added.length}
        onAdded={(a) => setAdded((now) => [...now, a])}
      />
    </div>
  );
}

export const threadQuery = (id: string) => ({
  queryKey: threadKey(id),
  queryFn: ({ pageParam }: { pageParam: string }) =>
    agentBankApi.thread(id, pageParam || undefined),
  initialPageParam: "",
  getNextPageParam: (last: ThreadPage) => last.next_cursor || undefined,
});

/** A chat with agent `id`, beside the chat list. */
export function AgentThread({ id }: { id: string }) {
  const qc = useQueryClient();
  const me = useAuthMeReader().data?.user?.sub;
  const summary = useQuery({
    queryKey: summaryKey(id),
    queryFn: () => agentBankApi.summary(id),
    retry: false,
  });
  const thread = useInfiniteQuery(threadQuery(id));
  const [money, setMoney] = useState(false);
  // B69.27 — an option in full (and two side by side in its panel), and words an option asked the agent for.
  const [full, setFull] = useState<ThreadPlanOption | null>(null);
  // B69.29 — "Share this plan", from the plan card or Share on an option.
  const [sharing, setSharing] = useState<Plan | null>(null);
  // B69.33 — the booked plan whose tickets and booking codes are open.
  const [tickets, setTickets] = useState<Plan | null>(null);
  const [asked, setAsked] = useState("");
  const clearAsked = useCallback(() => setAsked(""), []);
  // B68.10 — after a decision in the thread, it is read again until the decision, the agent's answer and (once it pays)
  // the receipt have landed, for at most REPLY_WAIT_MS.
  const [decided, setDecided] = useState<string | null>(null);
  // B69.45 — after an answer to the agent's questions, the thread is read again until the agent replies to it.
  const [answerSent, setAnswerSent] = useState<string | null>(null);
  // Pages arrive newest first; each is oldest first within itself.
  const items = [...(thread.data?.pages ?? [])]
    .reverse()
    .flatMap((p) => p.items ?? []);
  const newest = items.at(-1);
  const newestKey = newest
    ? `${newest.kind}:${newest.message?.id ?? newest.request?.approval_id ?? newest.receipt?.id ?? newest.plan?.id ?? newest.option?.item.id ?? newest.service?.id ?? newest.questions?.id}:${newest.request?.outcome ?? ""}:${newest.service?.connection ? "on" : ""}`
    : "";

  const settled = decided !== null && afterDecision(items, decided);
  useEffect(() => {
    if (decided === null || settled) return;
    const tick = setInterval(
      () => void qc.invalidateQueries({ queryKey: threadKey(id) }),
      REPLY_POLL_MS,
    );
    const stop = setTimeout(() => setDecided(null), REPLY_WAIT_MS);
    return () => {
      clearInterval(tick);
      clearTimeout(stop);
    };
  }, [decided, settled, id, qc]);

  const replied = answerSent !== null && answered(items, answerSent);
  useEffect(() => {
    if (answerSent === null || replied) return;
    const tick = setInterval(
      () => void qc.invalidateQueries({ queryKey: threadKey(id) }),
      REPLY_POLL_MS,
    );
    const stop = setTimeout(() => setAnswerSent(null), REPLY_WAIT_MS);
    return () => {
      clearInterval(tick);
      clearTimeout(stop);
    };
  }, [answerSent, replied, id, qc]);

  // Opening the chat marks it read, and so does each item that lands while it is open; the list's counts follow.
  const read = useMutation({
    mutationFn: () => agentBankApi.readThread(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: CHATS_KEY }),
  });
  const { mutate: markRead } = read;
  useEffect(() => {
    if (thread.isSuccess) markRead();
  }, [id, newestKey, thread.isSuccess, markRead]);

  // Money that moved in the thread rolls the header's balance; the thread sits at its newest item.
  const scroller = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!newestKey) return;
    void qc.invalidateQueries({ queryKey: summaryKey(id) });
    if (scroller.current)
      scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [newestKey, id, qc]);

  const s = summary.data;
  return (
    <section
      data-design="pocket"
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-3"
      data-testid="agent-thread"
      data-agent={id}
    >
      {summary.isError ? (
        <p className="text-body text-ink-2">
          {isSessionExpired(summary.error)
            ? "This agent can’t be read until you sign in again."
            : "This agent could not be read just now. Nothing changed."}
        </p>
      ) : !s ? (
        <Shapes rows={2} />
      ) : (
        <Header s={s} onMoney={() => setMoney(true)} />
      )}
      <div
        ref={scroller}
        className="grid min-h-0 flex-1 content-start gap-1.75 overflow-y-auto pb-2 pr-1"
        data-testid="thread"
      >
        {s ? <FirstLine name={s.agent.name} /> : null}
        {thread.hasNextPage ? (
          <button
            type="button"
            onClick={() => void thread.fetchNextPage()}
            disabled={thread.isFetchingNextPage}
            className={cn(
              "mx-auto rounded-pill px-3 py-1 text-micro font-semibold text-ink-2 transition-colors duration-fast hover:bg-cloud",
              pocketFocusRing,
            )}
          >
            Earlier
          </button>
        ) : null}
        {thread.isError ? (
          <div role="alert" className="grid justify-items-start gap-2">
            <p className="text-body text-ink-2">
              {isSessionExpired(thread.error)
                ? "This chat can’t be read until you sign in again."
                : "This chat could not be read just now."}
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void thread.refetch()}
            >
              Try again
            </Button>
          </div>
        ) : thread.isPending ? (
          <Shapes rows={3} />
        ) : (
          stripRows(threadRows(items)).map((r) =>
            "day" in r ? (
              <DayPill key={r.key} day={r.day} />
            ) : "strip" in r ? (
              <OptionStrip
                key={r.key}
                strip={r.strip}
                agentId={id}
                onOpen={setFull}
              />
            ) : r.item.kind === "service" && r.item.service ? (
              s ? (
                <ServiceCard
                  key={r.key}
                  s={r.item.service}
                  agentId={id}
                  agentName={s.agent.name}
                  currency={serviceCurrency(s.agent)}
                />
              ) : null
            ) : r.item.kind === "questions" && r.item.questions ? (
              <QuestionsBlock
                key={r.key}
                asked={r.item.questions}
                agentId={id}
                onAnswered={setAnswerSent}
              />
            ) : r.item.kind === "plan" && r.item.plan ? (
              <Fragment key={r.key}>
                <PlanCard
                  plan={r.item.plan}
                  agentName={s?.agent.name}
                  onOpen={setFull}
                  onShare={setSharing}
                  onTickets={setTickets}
                />
                {s &&
                needsProtection(r.item.plan) &&
                r.item.plan.status !== "cancelled" &&
                r.item.plan.status !== "booked" &&
                !planAsked(items, r.item.plan.id) ? (
                  <TripProtectionCard
                    plan={r.item.plan}
                    agentName={s.agent.name}
                    onAsk={setAsked}
                  />
                ) : null}
              </Fragment>
            ) : r.item.kind === "message" && r.item.message ? (
              <Bubble key={r.key} m={r.item.message} agentId={id} />
            ) : r.item.kind === "receipt" ? (
              <Receipt
                key={r.key}
                item={r.item}
                agentId={id}
                agentName={s?.agent.name ?? ""}
                me={me}
              />
            ) : r.item.kind === "request" ? (
              <RequestCard
                key={r.key}
                item={r.item}
                agentId={id}
                agentName={s?.agent.name ?? "Your agent"}
                onDecided={setDecided}
              />
            ) : r.item.kind === "decision" ? (
              <Decision key={r.key} item={r.item} me={me} />
            ) : null,
          )
        )}
      </div>
      {s ? (
        <Composer
          s={s}
          items={items}
          onMoney={() => setMoney(true)}
          asked={asked}
          onAsked={clearAsked}
        />
      ) : null}
      {s && full ? (
        <OptionPanel
          o={full}
          agentId={id}
          agentName={s.agent.name}
          onClose={() => setFull(null)}
          onAsk={(words) => {
            setFull(null);
            setAsked(words);
          }}
          onShare={(p) => {
            setFull(null);
            setSharing(p);
          }}
        />
      ) : null}
      {sharing ? (
        <PlanShareSheet plan={sharing} onClose={() => setSharing(null)} />
      ) : null}
      {tickets ? (
        <TicketsPanel
          plan={tickets}
          agentName={s?.agent.name ?? "Your agent"}
          onClose={() => setTickets(null)}
        />
      ) : null}
      {s ? (
        <MoneySheet
          s={s}
          open={money}
          onClose={() => setMoney(false)}
          currency={pickAccount(s)?.currency}
        />
      ) : null}
    </section>
  );
}
