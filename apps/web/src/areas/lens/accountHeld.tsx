import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Icon } from "@talyvor/ui/pocket";
import { cn } from "@talyvor/ui";
import { ACCOUNT_KEY, readWorkspaceAccount } from "./agentBankApi";

// B30.150 — an account Lens holds for review (B30.149) can sign in and read, and moves no money until an operator
// releases it. It is told one calm sentence, Lens's notice, and every money action is greyed out with that sentence as
// its reason. Nothing here names a list, a match or why: the sentence is all the account holder reads.

/** Lens's AccountReviewSentence, for a held account whose answer carries no notice of its own. */
export const ACCOUNT_HELD_SENTENCE =
  "We’re checking a few details on your account. We’ll be in touch.";

/**
 * The sentence while the session's account is held for review, else undefined — so a money button can pass it straight
 * to disabledReason. Undefined while the account is read and when the read fails: Lens refuses a held account's money
 * routes on its own, so a failed read never greys out an account that is not held.
 */
export function useHeldNotice(): string | undefined {
  return useQuery({
    queryKey: ACCOUNT_KEY,
    queryFn: readWorkspaceAccount,
    staleTime: 60_000,
    retry: false,
    // Mounted inside screens that useAccount draws: a refetch on each mount after a failed read would put the read back
    // in flight, unmount the screen that mounted it, and go round again (as MoneySteps found).
    retryOnMount: false,
    select: (a) =>
      a.under_review === true ? a.notice || ACCOUNT_HELD_SENTENCE : undefined,
    notifyOnChangeProps: ["data"],
  }).data;
}

/**
 * On every page while the account is held, drawn where KillBanner draws Every agent is paused (B57.250): the reference's
 * notice frame (pocket.css .killbar: 14px above and below, 18px before, 16px after), in the calm colours of its notes
 * (.note2: a cloud ground, the icon in ink-2) rather than the paused notice's red, with no button: there is nothing to press.
 */
export function AccountHeldBanner() {
  const notice = useHeldNotice();
  if (notice === undefined) return null;
  return (
    <div
      role="status"
      data-testid="account-held"
      className="mb-4.5 flex items-center gap-2.5 rounded-inset bg-cloud-2 py-3.5 pl-4.5 pr-4"
    >
      <Icon name="clock" className="shrink-0 text-ink-2" />
      <p className="text-body text-ink">{notice}</p>
    </div>
  );
}

/**
 * A row of money actions while the account is held: the same words, greyed out, each described by the sentence drawn
 * once beneath them. The first is the main button, as it is when the account is not held. end sets them on the right
 * from wide up, as Home's are.
 */
export function HeldActions({
  words,
  notice,
  end = false,
}: {
  words: string[];
  notice: string;
  end?: boolean;
}) {
  const reason = useId();
  return (
    // B57.250 — the reason starts where the buttons start; from wide up, end moves the whole block to the right.
    <div className={cn("grid justify-items-start gap-1", end && "wide:justify-end")}>
      <div className={cn("flex flex-wrap gap-2", end && "wide:justify-end")}>
        {words.map((w, i) => (
          <Button
            key={w}
            variant={i === 0 ? "primary" : "white"}
            disabled
            aria-describedby={reason}
            icon={
              w === "Add money" ? <Icon name="plus" size={18} /> : undefined
            }
          >
            {w}
          </Button>
        ))}
      </div>
      <p id={reason} className="text-caption text-ink-3">
        {notice}
      </p>
    </div>
  );
}
