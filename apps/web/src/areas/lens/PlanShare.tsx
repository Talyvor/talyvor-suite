import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  Chip,
  Dialog,
  Icon,
  type IconName,
  Row,
  Switch,
  pocketFocusRing,
  showSnack,
} from "@talyvor/ui/pocket";
import { cn } from "@talyvor/ui";
import { isSessionExpired } from "../../lib/productState";
import {
  publicPlanKey,
  PublicPlanPreview,
  planDates,
  planLink,
} from "../share/SharedPlan";
import { type Plan, type PlanShareShows, agentBankApi } from "./agentBankApi";

// PlanShare.tsx — B69.29: "Share this plan" (talyvor-chat CHAT-DESIGN.md section 10, screen 16, the web's panel). A
// preview of the plan; "In Talyvor", where a person or a group gets the live card once chats with people and groups
// come (Chat Phases 2 and 3), so it is off here and says so; "Outside Talyvor": a link (the browser's own share sheet
// where it has one, else copied) and "See the page", the page as a person outside Talyvor opens it; "What the page
// shows": Prices and Who is going, and once shared "The link is on" — switching it off makes the page 404. Lens keeps
// the link and decides what its page carries (B69.4); booking codes, tickets, payments and traveller details are
// never on it. Nothing here moves money.
//
// B57.260 — drawn in Pocket as the reference draws `share` (shots/talyvor-chat-screen-16-*.png): the preview leads with
// the plan's picture and its dates ("Fri 11 to Sun 13 December · 4 items"), and each part is a white card of Pocket rows.

/** The line under "What the page shows" (CHAT-DESIGN.md section 10, word for word). */
export const NEVER_LINE =
  "Never on the page: booking codes, tickets, payments and traveller details.";

/** "4 items" under the plan's title in the preview. */
const itemsLine = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

const shareKey = (plan: string) => ["plan-share", plan] as const;

const failed = (e: unknown) =>
  isSessionExpired(e)
    ? "Nothing changed. Sign in again, then try once more."
    : "Nothing changed. You can try again.";

function Tile({ name }: { name: IconName }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-pill bg-cloud text-ink">
      <Icon name={name} size={18} />
    </span>
  );
}

/** A row that is one control: the title is the button, stretched over the whole row, and the line under it says what it
 *  does. */
function ActionRow({
  icon,
  title,
  line,
  onClick,
  disabled,
  testId,
}: {
  icon: IconName;
  title: string;
  line: string;
  onClick: () => void;
  disabled?: boolean;
  testId: string;
}) {
  return (
    <div
      className={cn(
        "relative flex items-center gap-3 rounded-control border-t border-line py-2.5 first:border-t-0 transition-colors duration-fast",
        !disabled && "hover:bg-tint",
      )}
    >
      <Tile name={icon} />
      <span className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          data-testid={testId}
          className={cn(
            "block text-left text-reading font-semibold text-ink transition-colors duration-fast after:absolute after:inset-0 after:rounded-control disabled:cursor-not-allowed disabled:text-ink-2",
            pocketFocusRing,
          )}
        >
          {title}
        </button>
        <span className="block text-body text-ink-3">{line}</span>
      </span>
      <Icon name="chev" size={16} className="text-ink-3" />
    </div>
  );
}

/** A row with a switch at its end. */
function SwitchRow({
  icon,
  title,
  line,
  checked,
  onChange,
  disabled,
}: {
  icon: IconName;
  title: string;
  line: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <Row
      leading={<Tile name={icon} />}
      title={title}
      line={line}
      action={
        <Switch
          aria-label={title}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onChange}
        />
      }
    />
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid gap-2" aria-label={title}>
      <h3 className="font-display text-head font-bold text-ink">{title}</h3>
      <Card tone="white" tight className="grid">
        {children}
      </Card>
    </section>
  );
}

/** Hands the link to the browser's own share sheet where it has one, else copies it. Resolves to what happened. */
async function handOver(link: string, title: string): Promise<"shared" | "copied" | "kept"> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title, url: link });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "kept";
    }
  }
  await navigator.clipboard.writeText(link);
  return "copied";
}

export function PlanShareSheet({
  plan,
  onClose,
}: {
  plan: Plan;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const share = useQuery({
    queryKey: shareKey(plan.id),
    queryFn: () => agentBankApi.planShare(plan.id),
    retry: false,
  });
  const live = share.data?.share ?? null;
  // Before there is a link the switches are this sheet's own: Prices on and Who is going off, as the design draws them.
  const [draft, setDraft] = useState<PlanShareShows>({
    prices: true,
    who: false,
  });
  const shows = live?.shows ?? draft;
  const [seeing, setSeeing] = useState(false);
  const settle = (token?: string) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: shareKey(plan.id) }),
      token
        ? qc.invalidateQueries({ queryKey: publicPlanKey(token) })
        : null,
    ]);
  const save = useMutation({
    mutationFn: (next: PlanShareShows) => agentBankApi.sharePlan(plan.id, next),
    onSuccess: (s) => {
      qc.setQueryData(shareKey(plan.id), { share: s });
      return settle(s.token);
    },
  });
  const off = useMutation({
    mutationFn: () => agentBankApi.unsharePlan(plan.id),
    onSuccess: () => {
      const token = live?.token;
      qc.setQueryData(shareKey(plan.id), { share: null });
      setSeeing(false);
      showSnack({ title: "The link is off. The page is gone" });
      return settle(token);
    },
  });
  const link = useMutation({
    mutationFn: async () => {
      const s = live ?? (await agentBankApi.sharePlan(plan.id, shows));
      qc.setQueryData(shareKey(plan.id), { share: s });
      return handOver(planLink(s.token), plan.title);
    },
    onSuccess: (how) => {
      if (how === "copied") showSnack({ title: "The link is copied" });
    },
  });
  const busy = save.isPending || off.isPending || link.isPending;
  const set = (k: keyof PlanShareShows, on: boolean) => {
    const next = { ...shows, [k]: on };
    if (live) save.mutate(next);
    else setDraft(next);
  };
  const error = save.error ?? off.error ?? link.error ?? share.error;
  const chosen = (plan.items ?? []).filter((i) => i.state === "chosen");
  const picture = chosen.find((i) => i.picture_url)?.picture_url;

  return (
    <Dialog
      open
      onClose={onClose}
      position="panel"
      title={seeing ? "The page outside Talyvor" : "Share this plan"}
    >
      {seeing && live ? (
        <PublicPlanPreview token={live.token} onBack={() => setSeeing(false)} />
      ) : (
        <div className="grid gap-5" data-testid="plan-share-sheet">
          <div
            className="flex items-center gap-3 rounded-solid bg-cloud p-2"
            data-testid="plan-share-preview"
          >
            {picture ? (
              <img
                src={picture}
                alt=""
                referrerPolicy="no-referrer"
                className="h-13 w-16 shrink-0 rounded-tile object-cover"
              />
            ) : (
              <span className="grid h-13 w-16 shrink-0 place-items-center rounded-tile bg-cloud-2 text-ink-3">
                <Icon name="doc" size={22} />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-reading font-semibold text-ink">
                {plan.title}
              </span>
              <span
                className="block truncate text-body text-ink-2"
                data-testid="plan-share-preview-line"
              >
                {[planDates(plan.days ?? []), itemsLine(chosen.length)]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
          </div>

          <Section title="In Talyvor">
            <div data-testid="plan-share-in-talyvor">
              <Row
                leading={<Tile name="chat" />}
                title="A person or a group"
                line="They get a live card once chats with people and groups open."
                action={<Chip tone="plain">Not yet</Chip>}
              />
            </div>
          </Section>

          <Section title="Outside Talyvor">
            <ActionRow
              icon="copy"
              title={live ? "Share the link again" : "Share a link"}
              line="Copies the link"
              onClick={() => link.mutate()}
              disabled={busy || share.isLoading}
              testId="plan-share-link"
            />
            <ActionRow
              icon="globe"
              title="See the page"
              line={
                live
                  ? "What a person outside Talyvor opens"
                  : "Once the link is on, what a person outside Talyvor opens"
              }
              onClick={() => setSeeing(true)}
              disabled={!live}
              testId="plan-share-see"
            />
          </Section>

          <Section title="What the page shows">
            <SwitchRow
              icon="coin"
              title="Prices"
              line="The total and each person’s part"
              checked={shows.prices}
              onChange={(on) => set("prices", on)}
              disabled={busy}
            />
            <SwitchRow
              icon="user"
              title="Who is going"
              line="A name shows only if that person agrees"
              checked={shows.who}
              onChange={(on) => set("who", on)}
              disabled={busy}
            />
            {live ? (
              <SwitchRow
                icon="eye"
                title="The link is on"
                line="Switch it off and the page is gone"
                checked
                onChange={(on) => {
                  if (!on) off.mutate();
                }}
                disabled={busy}
              />
            ) : null}
          </Section>
          <p
            className="flex items-start gap-2 text-body text-ink-2"
            data-testid="plan-share-never"
          >
            <span className="mt-0.5 text-ink-3">
              <Icon name="lock" size={14} />
            </span>
            <span>{NEVER_LINE}</span>
          </p>
          {error ? (
            <p role="alert" className="text-caption text-ink">
              {failed(error)}
            </p>
          ) : null}
          <Button variant="secondary" onClick={onClose}>
            Done
          </Button>
        </div>
      )}
    </Dialog>
  );
}
