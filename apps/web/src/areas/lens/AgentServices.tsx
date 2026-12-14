import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  Chip,
  Dialog,
  Eyebrow,
  Icon,
  type IconName,
  Money,
  Row,
  Shapes,
  faceColours,
  fnv1a,
  Switch,
  pocketFocusRing,
} from "@talyvor/ui/pocket";
import { cn, playSound } from "@talyvor/ui";
import { isSessionExpired } from "../../lib/productState";
import { OnThePhone, useKeys } from "./AgentBank";
import { assertOver } from "./passkeys";
import { agentCurrency } from "./rulesCurrency";
import {
  type Agent,
  AgentBankError,
  type AgentService,
  type ServiceGrant,
  type ServiceProvider,
  type ServiceSuggestion,
  agentBankApi,
} from "./agentBankApi";

// AgentServices.tsx — B69.28: connect a service and "Its services" on the agent card, on the web (talyvor-chat
// CHAT-DESIGN.md section 10, screen 14; Lens B69.1). A service the agent showed its owner is a solid card in its chat,
// drawn from Lens's list and the connection as it is now, never from the agent's words. The sheet connects it through
// Lens's signed connect: anything wider than what the agent holds there (a first connection, a new ability, a higher
// limit) is signed with today's passkey over Lens's challenge for exactly that grant, as an approval is; a narrower one
// and Disconnect apply at once, unsigned. Nothing here moves money. Tangerine only on the sheet's edge, the yes.

export const SERVICES_KEY = ["services"] as const;
export const agentServicesKey = (id: string) => ["agent-services", id] as const;
const threadKeyOf = (id: string) => ["agent-thread", id] as const;

/** A service's door, in the design's words. */
export const DOOR_WORDS: Record<string, string> = {
  talyvor: "Through Talyvor",
  own_account: "Your own account there",
  business: "A business on Talyvor",
};

/** A service's kind, in words. */
export const KIND_WORDS: Record<string, string> = {
  stays: "Stays",
  flights: "Flights",
  events: "Events and tickets",
  tables: "Restaurant tables",
};

/** The abilities in the order the sheet shows them, with the design's words. */
const ABILITIES: readonly [string, string, string, IconName][] = [
  ["search", "Search", "Find places, times and prices", "search"],
  ["book", "Book", "Inside the limit below, or after your yes", "check"],
  ["change", "Change a booking", "The cost is shown before your yes", "arrow"],
  ["cancel", "Cancel a booking", "What comes back is shown first", "x"],
];

/**
 * The abilities Lens lets an owner give today (Lens B69.1's serviceAbilitiesNow, with Book since B69.6): Search, always
 * on, and Book as a switch (B69.32). Change and Cancel join the sheet as switches with later stages.
 */
export const ABILITIES_NOW: readonly string[] = ["search", "book"];

/** "The most for one booking": the three amounts the sheet offers, in minor units of the agent's currency. */
export const LIMITS = [10000, 30000, 60000] as const;

/** The currency a connection's limit is in: the agent's own when Lens takes it for a limit (GBP, EUR or USD), else USD. */
export function serviceCurrency(agent: Pick<Agent, "wallet_kind" | "fiat_currency">): string {
  const c = agentCurrency(agent);
  return c === "GBP" || c === "EUR" || c === "USD" ? c : "USD";
}

/** What a new connection starts at. */
const LIMIT_FIRST = 30000;

/** The chip on a service's row: what the agent holds there, or what the owner can do. */
export function serviceChip(
  p: ServiceProvider,
  c: AgentService | null | undefined,
): "Search and book" | "Search only" | "Connect" | "Not yet" {
  if (p.status !== "live") return "Not yet";
  if (!c) return "Connect";
  return c.abilities.includes("book") ? "Search and book" : "Search only";
}

/** Its kind and its door: "Flights · Through Talyvor". */
export function serviceSub(p: ServiceProvider): string {
  return [KIND_WORDS[p.kind], DOOR_WORDS[p.door]].filter(Boolean).join(" · ");
}

/** Whether g gives more than c: a first connection, a new ability, a higher limit or another currency (as Lens judges). */
export function widens(c: AgentService | null | undefined, g: ServiceGrant): boolean {
  if (!c || c.currency !== g.currency || g.limit_minor > c.limit_minor) return true;
  return g.abilities.some((a) => !c.abilities.includes(a));
}

/** A service's colour: one of the seven agent colours, picked from its id as an agent's face is (Lens sends none). */
export function serviceHue(id: string): (typeof faceColours)[number] {
  return faceColours[fnv1a(id) % faceColours.length];
}

/**
 * A service's tile: its initials on a round tile tinted with its colour and ringed in it (the design's .svct); grey
 * while it has no door for agents.
 */
export function ServiceTile({ p, size = 44 }: { p: ServiceProvider; size?: number }) {
  const initials = p.name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <span
      aria-hidden
      data-testid="svc-tile"
      style={
        {
          width: size,
          height: size,
          "--sv": p.status === "live" ? `var(--agent-${serviceHue(p.id)})` : "var(--ink-3)",
          background: "color-mix(in srgb, var(--sv) 18%, var(--page))",
          boxShadow: "inset 0 0 0 1.5px color-mix(in srgb, var(--sv) 55%, transparent)",
        } as React.CSSProperties
      }
      className="grid shrink-0 place-items-center rounded-pill font-display text-body font-bold text-ink"
    >
      {initials}
    </span>
  );
}

/** Why a change to a service did not go through, in words. */
export function serviceRefusal(err: unknown): string {
  if (err instanceof DOMException && err.name === "NotAllowedError")
    return "Cancelled. Nothing changed.";
  if (isSessionExpired(err)) return "Nothing changed. Sign in again, then try once more.";
  if (err instanceof AgentBankError && err.status === 403)
    return "Sign this with your passkey. Nothing changed.";
  if (err instanceof AgentBankError && err.status === 409 && err.sentence)
    return `${err.sentence}. Nothing changed.`;
  return "Nothing changed. You can try again.";
}

/**
 * Connects, widens, narrows or disconnects one service of an agent, once per press. A change wider than what the agent
 * holds there asks Lens for the challenge naming exactly that grant and signs it with this browser's passkey, as an
 * approval is signed; it is never sent unsigned while the workspace holds a key. A narrower change and Disconnect send
 * at once.
 */
export function useServiceChange(agentId: string, service: ServiceProvider, current: AgentService | null, done: { connected?: () => void; disconnected?: () => void } = {}) {
  const qc = useQueryClient();
  const keys = useKeys();
  const sent = useRef(false);
  const settle = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: agentServicesKey(agentId) }),
      qc.invalidateQueries({ queryKey: threadKeyOf(agentId) }),
    ]);
  const change = useMutation({
    mutationFn: async (g: ServiceGrant) => {
      if (!widens(current, g)) return agentBankApi.connectService(agentId, service.id, g);
      if (!keys.signed) return agentBankApi.connectService(agentId, service.id, g);
      const c = await agentBankApi.serviceChallenge(agentId, service.id, g);
      // Lens says it widens and offers no passkey to sign with: nothing is sent unsigned.
      if (c.widens && !c.allow_credentials?.length) throw new AgentBankError(403, "", "");
      return agentBankApi.connectService(agentId, service.id, g, c.widens ? await assertOver(c) : undefined);
    },
    onSuccess: () => {
      playSound("approved");
      done.connected?.();
    },
    onError: () => playSound("refused"),
    onSettled: () => {
      sent.current = false;
      return settle();
    },
  });
  const disconnect = useMutation({
    mutationFn: () => agentBankApi.disconnectService(agentId, service.id),
    onSuccess: () => done.disconnected?.(),
    onSettled: () => {
      sent.current = false;
      return settle();
    },
  });
  const once = <T,>(run: (v: T) => void) => (v: T) => {
    if (sent.current) return;
    sent.current = true;
    run(v);
  };
  return {
    keys,
    /** A widening can't be signed here: only the phone's key, or none live. */
    phoneOnly: keys.onlyThePhone || keys.noLiveKey,
    busy: change.isPending || disconnect.isPending,
    error: change.error ?? disconnect.error,
    apply: once<ServiceGrant>((g) => change.mutate(g)),
    disconnect: once<void>(() => disconnect.mutate()),
    connected: change.isSuccess,
  };
}

function SheetHead({ p, line }: { p: ServiceProvider; line: string }) {
  return (
    <div className="flex items-center gap-3">
      <ServiceTile p={p} size={48} />
      <span className="grid min-w-0">
        <span className="font-display text-reading font-bold text-ink">{line}</span>
        <span className="text-body text-ink-2">{serviceSub(p)}</span>
      </span>
    </div>
  );
}

function SubHead({ children }: { children: React.ReactNode }) {
  return <h3 className="mt-1 font-display text-reading font-bold text-ink">{children}</h3>;
}

function FactRow({ icon, title, line }: { icon: IconName; title: string; line: string }) {
  return (
    <div className="flex items-start gap-3 py-2">
      <span className="grid size-10 shrink-0 place-items-center rounded-pill bg-cloud-2 text-ink">
        <Icon name={icon} size={18} />
      </span>
      <span className="grid min-w-0">
        <span className="font-semibold text-ink">{title}</span>
        <span className="text-body text-ink-3">{line}</span>
      </span>
    </div>
  );
}

/**
 * "<name> can": Search, always on, and the switches Lens lets an owner give at this stage. Book's switch turns it on or
 * off: in the connect sheet for the grant to come, in the manage sheet at once (on is more, so signed; off is less).
 */
function Abilities({
  agentName,
  p,
  has,
  onSwitch,
  disabled,
}: {
  agentName: string;
  p: ServiceProvider;
  has: string[];
  onSwitch: (ability: string, on: boolean) => void;
  disabled?: boolean;
}) {
  const shown = ABILITIES.filter(([k]) => p.abilities.includes(k) && ABILITIES_NOW.includes(k));
  return (
    <>
      <SubHead>{`${agentName} can`}</SubHead>
      <Card tone="white" tight className="py-1" data-testid="svc-abilities">
        {shown.map(([k, title, line, icon]) => (
          <div key={k} className="flex items-center gap-3">
            <span className="min-w-0 flex-1">
              <FactRow icon={icon} title={title} line={line} />
            </span>
            {k === "search" ? (
              <Chip>Always</Chip>
            ) : (
              <Switch
                checked={has.includes(k)}
                disabled={disabled}
                aria-label={title}
                data-testid={`svc-switch-${k}`}
                onCheckedChange={(on) => onSwitch(k, on)}
              />
            )}
          </div>
        ))}
      </Card>
    </>
  );
}

/** "The most for one booking": three amounts in the agent's currency, and the one it holds when that is another. */
function LimitPick({
  currency,
  value,
  held,
  disabled,
  onPick,
}: {
  currency: string;
  value: number;
  held?: number;
  disabled: boolean;
  onPick: (n: number) => void;
}) {
  const amounts = [...new Set([...LIMITS, ...(held ? [held] : [])])].sort((a, b) => a - b);
  return (
    <>
      <SubHead>The most for one booking</SubHead>
      {/* One track, the chosen amount in ink (the design’s .seg.lim); the others wear the control edge, 3:1 in dark too. */}
      <div
        role="radiogroup"
        aria-label="The most for one booking"
        data-track=""
        className="grid auto-cols-fr grid-flow-col gap-1.5 rounded-pill bg-cloud p-1"
        data-testid="svc-limit"
      >
        {amounts.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            disabled={disabled}
            onClick={() => onPick(n)}
            className={cn(
              "h-11 min-w-0 whitespace-nowrap rounded-pill px-2.5 font-mono text-body font-semibold disabled:opacity-50",
              value === n ? "bg-primary text-on-primary" : "text-ink shadow-edge",
              pocketFocusRing,
            )}
          >
            <Money minor={n} currency={currency} />
          </button>
        ))}
      </div>
    </>
  );
}

function GetsNeverGets({ p, agentName }: { p: ServiceProvider; agentName: string }) {
  return (
    <>
      <SubHead>{`${p.name} gets`}</SubHead>
      <Card tone="white" tight className="py-1">
        <FactRow icon="user" title="Your name and traveller details" line={`Only when ${agentName} books, sent straight from Talyvor`} />
      </Card>
      <SubHead>{`${p.name} never gets`}</SubHead>
      <Card tone="white" tight className="py-1">
        <FactRow icon="x" title="Your balance, your other agents or your Face ID" line="And nothing from your chats" />
      </Card>
    </>
  );
}

/**
 * The connect sheet (screen 14's svcConnect) for a service the agent does not hold, and the same switches and limit with
 * Disconnect (svcManage) for one it holds. Connecting sends once, signed; in the manage sheet a higher limit is signed
 * at once and a lower one applies at once.
 */
export function ServiceSheet({
  open,
  onClose,
  agentId,
  agentName,
  currency,
  p,
  current,
  position,
}: {
  open: boolean;
  onClose: () => void;
  agentId: string;
  agentName: string;
  currency: string;
  p: ServiceProvider;
  current: AgentService | null;
  /** "panel" in the chat; from the agent card, itself the right panel, a dialog over it. */
  position?: "panel";
}) {
  // Connected or disconnected, the sheet closes: the chat says so, and the card's row shows its chip.
  const ch = useServiceChange(agentId, p, current, current ? { disconnected: onClose } : { connected: onClose });
  const [limit, setLimit] = useState<number>(current?.limit_minor ?? LIMIT_FIRST);
  const [abilities, setAbilities] = useState<string[]>(current?.abilities ?? ["search"]);
  const grantOf = (n: number, has: string[] = current?.abilities ?? abilities): ServiceGrant => ({
    abilities: has,
    limit_minor: n,
    currency: current?.currency ?? currency,
  });
  const switched = (has: string[], k: string, on: boolean) => (on ? [...has.filter((x) => x !== k), k] : has.filter((x) => x !== k));
  const held = ch.keys.hold || ch.busy;
  const failed = ch.error ? (
    <p role="alert" className="text-body text-ink">
      {serviceRefusal(ch.error)}
    </p>
  ) : null;
  if (current) {
    const more = (n: number) => widens(current, grantOf(n));
    return (
      <Dialog open={open} onClose={onClose} title={p.name} position={position}>
        <div className="grid gap-3" data-testid="svc-manage" data-service={p.id}>
          <SheetHead p={p} line={serviceChip(p, current)} />
          <Abilities
            agentName={agentName}
            p={p}
            has={current.abilities}
            disabled={held}
            onSwitch={(k, on) => {
              const g = grantOf(current.limit_minor, switched(current.abilities, k, on));
              if (widens(current, g) && ch.phoneOnly) return;
              ch.apply(g);
            }}
          />
          <LimitPick
            currency={current.currency}
            value={current.limit_minor}
            held={current.limit_minor}
            disabled={held}
            onPick={(n) => {
              if (n === current.limit_minor || (more(n) && ch.phoneOnly)) return;
              ch.apply(grantOf(n));
            }}
          />
          <p className="text-caption text-ink-3">{`More for ${agentName} needs your passkey. Less takes effect at once.`}</p>
          {ch.phoneOnly ? <OnThePhone>A higher limit needs a passkey on this browser.</OnThePhone> : null}
          {failed}
          <Button
            variant="secondary"
            icon={<Icon name="x" size={18} />}
            disabled={ch.busy}
            onClick={() => ch.disconnect(undefined)}
            data-testid="svc-disconnect"
          >
            Disconnect
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Done
          </Button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog open={open} onClose={onClose} title={`Connect ${p.name}?`} position={position} className="overflow-hidden">
      {/* The sheet's tangerine edge, as today's approval sheet's (SheetFrame): this sheet is a yes. */}
      <span data-edge="" aria-hidden="true" className="absolute inset-x-0 top-0 h-1.75 bg-tangerine" />
      <div className="grid gap-3" data-testid="svc-connect" data-service={p.id}>
        <SheetHead p={p} line={p.name} />
        <Abilities agentName={agentName} p={p} has={abilities} disabled={ch.busy} onSwitch={(k, on) => setAbilities((h) => switched(h, k, on))} />
        <LimitPick currency={currency} value={limit} disabled={ch.busy} onPick={setLimit} />
        <GetsNeverGets p={p} agentName={agentName} />
        {failed}
        {ch.phoneOnly ? (
          <OnThePhone>Connect this with a passkey on this browser.</OnThePhone>
        ) : (
          <Button
            icon={ch.keys.signed ? <Icon name="key" size={18} /> : undefined}
            disabled={held || ch.connected}
            onClick={() => ch.apply(grantOf(limit))}
            data-testid="svc-connect-yes"
          >
            {ch.keys.signed ? "Connect with your passkey" : "Connect"}
          </Button>
        )}
        <Button variant="secondary" onClick={onClose}>
          Not now
        </Button>
      </div>
    </Dialog>
  );
}

/** "Not yet" (svcSoon): why, and "Tell me when". */
export function ServiceSoon({
  open,
  onClose,
  agentName,
  p,
  position,
}: {
  open: boolean;
  onClose: () => void;
  agentName: string;
  p: ServiceProvider;
  position?: "panel";
}) {
  const qc = useQueryClient();
  const tell = useMutation({
    mutationFn: () => agentBankApi.tellMeWhen(p.id),
    onSettled: () => qc.invalidateQueries({ queryKey: SERVICES_KEY }),
  });
  const told = p.tell_me_when || tell.isSuccess;
  return (
    <Dialog open={open} onClose={onClose} title={p.name} position={position}>
      <div className="grid gap-3" data-testid="svc-soon" data-service={p.id}>
        <SheetHead p={p} line="Not yet" />
        <p className="text-reading text-ink-2">
          {`${p.name} has no door for agents yet. Talyvor only uses a service’s official door, so ${agentName} can’t search or book there.`}
        </p>
        {tell.isError ? (
          <p role="alert" className="text-body text-ink">
            {serviceRefusal(tell.error)}
          </p>
        ) : null}
        <Button
          variant={told ? "secondary" : "primary"}
          icon={<Icon name={told ? "check" : "bell"} size={18} />}
          disabled={told || tell.isPending}
          onClick={() => tell.mutate()}
          data-testid="svc-tell"
        >
          {told ? "We tell you when it opens" : "Tell me when"}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </Dialog>
  );
}

/** Opens the right sheet for one service: connect, manage or not yet. */
function ServiceSheets({
  agentId,
  agentName,
  currency,
  p,
  current,
  onClose,
  position,
}: {
  agentId: string;
  agentName: string;
  currency: string;
  p: ServiceProvider;
  current: AgentService | null;
  onClose: () => void;
  position?: "panel";
}) {
  if (p.status !== "live") return <ServiceSoon open onClose={onClose} agentName={agentName} p={p} position={position} />;
  return <ServiceSheet open onClose={onClose} agentId={agentId} agentName={agentName} currency={currency} p={p} current={current} position={position} />;
}

/** "Its services" on the agent card, before "What it can and can't do": a row per service on Lens's list with its chip. */
export function ItsServices({ agentId, agentName, currency, mine }: { agentId: string; agentName: string; currency: string; mine: boolean }) {
  const list = useQuery({ queryKey: SERVICES_KEY, queryFn: agentBankApi.services, staleTime: 60_000 });
  const held = useQuery({ queryKey: agentServicesKey(agentId), queryFn: () => agentBankApi.agentServices(agentId) });
  const [open, setOpen] = useState<string | null>(null);
  const services = list.data?.services ?? [];
  const connections = held.data?.services ?? [];
  const connection = (id: string) => connections.find((c) => c.service.id === id) ?? null;
  const opened = services.find((s) => s.id === open);
  return (
    <>
      <div className="mt-3 flex items-center justify-between gap-3">
        <h3 className="font-display text-head font-bold text-ink">Its services</h3>
      </div>
      {list.isError || held.isError ? (
        <p className="text-body text-ink-2">
          {isSessionExpired(list.error ?? held.error)
            ? "Its services can’t be read until you sign in again."
            : `${agentName}’s services could not be read just now.`}
        </p>
      ) : !list.data || !held.data ? (
        <Shapes rows={2} />
      ) : (
        <>
          <Card tone="white" tight className="divide-y divide-line py-1" data-testid="acard-services">
            {services.map((p) => {
              const chip = serviceChip(p, connection(p.id));
              // The row is one press, named by its service: a button stretched over the row, so the row's own words
              // stay words (its name, its kind and door, its chip) and are not a three-line button label.
              return (
                <div key={p.id} data-testid="svc-row" data-service={p.id} className="relative">
                  <Row
                    leading={<ServiceTile p={p} />}
                    title={p.name}
                    line={serviceSub(p)}
                    action={
                      // "Search and book" in ink; the rest plain (the design's .chip.ink).
                      <Chip id={`svc-chip-${p.id}`} data-testid="svc-chip" className={chip === "Search and book" ? "bg-primary text-on-primary" : undefined}>
                        {chip}
                      </Chip>
                    }
                  />
                  {mine ? (
                    <button
                      type="button"
                      aria-label={p.name}
                      aria-describedby={`svc-chip-${p.id}`}
                      onClick={() => setOpen(p.id)}
                      className={cn("absolute inset-0 rounded-inset", pocketFocusRing)}
                    />
                  ) : null}
                </div>
              );
            })}
          </Card>
          <p className="px-1 text-caption text-ink-2">{`${agentName} can use a service only where it says so here. One tap disconnects.`}</p>
        </>
      )}
      {opened ? (
        <ServiceSheets agentId={agentId} agentName={agentName} currency={currency} p={opened} current={connection(opened.id)} onClose={() => setOpen(null)} />
      ) : null}
    </>
  );
}

const clock = (at: string) =>
  new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });

/**
 * A service the agent showed its owner, in its chat: the solid card "Service · Not connected" with "See what it asks"
 * while it is not connected, and the centred line "You connected <service> · <what it holds>" once it is. Both are drawn
 * from Lens's list and the connection as it is now.
 */
export function ServiceCard({
  s,
  agentId,
  agentName,
  currency,
}: {
  s: ServiceSuggestion;
  agentId: string;
  agentName: string;
  currency: string;
}) {
  const [open, setOpen] = useState(false);
  const p = s.service;
  if (s.connection) {
    return (
      <p
        data-testid="thread-service-connected"
        className="mx-auto flex max-w-80 items-center gap-2 rounded-pill bg-cloud px-3.5 py-1.5 text-center text-caption text-ink-2 shadow-edge"
      >
        <span className="shrink-0 text-ink-3">
          <Icon name="link" size={14} />
        </span>
        <span>{`You connected ${p.name} · ${serviceChip(p, s.connection)} · ${clock(s.connection.connected_at)}`}</span>
      </p>
    );
  }
  return (
    <div
      data-testid="thread-service"
      data-solid="true"
      data-service={p.id}
      role="group"
      aria-label="A service to connect"
      className="grid w-full max-w-85 justify-self-start gap-3 rounded-solid bg-page p-4 shadow-pocket wide:max-w-95"
    >
      <span className="flex items-center gap-2">
        <span className="text-ink-3">
          <Icon name="link" size={16} />
        </span>
        <Eyebrow className="flex-1">Service</Eyebrow>
        <Chip dot>{p.status === "live" ? "Not connected" : "Not yet"}</Chip>
      </span>
      <span className="flex items-center gap-3">
        <ServiceTile p={p} />
        <span className="grid min-w-0">
          <span className="font-display text-reading font-bold text-ink">{p.name}</span>
          <span className="text-body text-ink-2">{serviceSub(p)}</span>
        </span>
      </span>
      <Button className="h-12" onClick={() => setOpen(true)} data-testid="thread-service-open">
        See what it asks
      </Button>
      {open ? (
        <ServiceSheets agentId={agentId} agentName={agentName} currency={currency} p={p} current={null} onClose={() => setOpen(false)} position="panel" />
      ) : null}
    </div>
  );
}
