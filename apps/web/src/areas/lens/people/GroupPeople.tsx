import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Chip, Dialog, Face, Icon, Pick, PickRow, Row, Shapes } from '@talyvor/ui/pocket'
import { chatApi, type ChatGroupAgent, type ChatGroupPerson, type ChatPerson, type ChatWhoMayAsk } from './chatApi'
import type { ChatDeviceSession } from './deviceSession'
import { chatDevice, initials } from './PeopleChats'

// GroupPeople.tsx — B68.103: a group's people on the web, as the phone's People sheet draws them (talyvor-mobile
// src/app/groups/[id].tsx, B57.272): each person with their role, each agent with its owner. An agent no admin has
// approved yet reads "Waiting for an admin" on its row (Lens B68.102: until then only its owner can ask it). An admin of
// the group approves it with a choice, "Everyone here can ask it" or "Only <owner> can ask it", and can change it from
// the agent's row at any time; everyone else sees who may ask it. Every read and change goes from this browser's own
// chat device, on its session with Lens, through the BFF on the person's own session (requireChatPerson).

const groupKey = (group: string) => ['chat-group', group] as const

/** The group as this browser's device reads it, with that device for a change; null while the browser isn't linked. */
async function readGroup(group: string) {
  const device = await chatDevice.callDevice()
  return device ? { device, group: await chatApi.group(device, group) } : null
}

/** Who may ask an agent here, in words: the owner is "you" when the agent is yours. */
export function whoMayAskWords(who: ChatWhoMayAsk, owner: string): string {
  if (who === 'everyone') return 'Everyone here can ask it'
  if (who === 'owner') return `Only ${owner} can ask it`
  return 'Waiting for an admin'
}

function AgentAsk({ device, group, agent, owner, admin }: { device: ChatDeviceSession; group: string; agent: ChatGroupAgent; owner: string; admin: boolean }) {
  const qc = useQueryClient()
  const now = agent.who_may_ask ?? 'pending'
  const [picked, setPicked] = useState<ChatWhoMayAsk | null>(null)
  const set = useMutation({
    mutationFn: (who: ChatWhoMayAsk) => chatApi.setWhoMayAsk(device, group, agent.id, who),
    onSuccess: () => {
      setPicked(null)
      void qc.invalidateQueries({ queryKey: groupKey(group) })
    },
  })
  const choices = (['everyone', 'owner'] as const).map((who) => ({ who, words: whoMayAskWords(who, owner) }))
  if (!admin)
    return (
      <p data-testid="group-agent-ask" className="m-0 pb-2.5 text-body text-ink-2">
        {now === 'pending' ? <Chip tone="wait">{whoMayAskWords(now, owner)}</Chip> : whoMayAskWords(now, owner)}
      </p>
    )
  const pending = now === 'pending'
  return (
    <div data-testid="group-agent-ask" className="grid gap-2 pb-2.5">
      {pending ? (
        <p className="m-0">
          <Chip tone="wait">{whoMayAskWords(now, owner)}</Chip>
        </p>
      ) : null}
      <PickRow label={`Who can ask ${agent.name}`}>
        {choices.map(({ who, words }) => (
          <Pick
            key={who}
            checked={(pending ? picked : now) === who}
            disabled={set.isPending}
            onCheckedChange={() => (pending ? setPicked(who) : who !== now && set.mutate(who))}
          >
            {words}
          </Pick>
        ))}
      </PickRow>
      {pending ? (
        <Button size="sm" className="justify-self-start" disabled={!picked || set.isPending} onClick={() => picked && set.mutate(picked)}>
          Approve
        </Button>
      ) : null}
      {set.isError ? (
        <p role="alert" className="m-0 text-caption text-ink">
          Nothing changed. Check your connection and try again.
        </p>
      ) : null}
    </div>
  )
}

/** People in a group's header: opens the group's people, its agents and who may ask each one. */
export function GroupPeople({ group, name, contacts }: { group: string; name: string; contacts: ChatPerson[] }) {
  const [open, setOpen] = useState(false)
  const read = useQuery({ queryKey: groupKey(group), queryFn: () => readGroup(group), enabled: open, retry: false })
  const device = read.data?.device
  const people = read.data?.group.people ?? []
  const me = people.find((p) => p.you)
  const admin = me?.role === 'admin'
  const nameOf = (p: ChatGroupPerson) => (p.agent ? p.agent.name : p.you ? 'You' : contacts.find((c) => c.id === p.person)?.name || p.name || 'Someone')
  const ownerOf = (a: ChatGroupAgent) => (me?.person && a.owner === me.person ? 'you' : a.owner_name || 'its owner')
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} aria-label="People in this group" data-testid="group-people-open">
        <Icon name="user" size={18} />
        <span className="hidden wide:inline">People</span>
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={name} position="panel">
        <div data-testid="group-people" className="grid gap-3">
          {read.isError || read.data === null ? (
            <div role="alert" className="grid justify-items-start gap-2">
              <p className="m-0 text-body text-ink-2">This group could not be read just now.</p>
              <Button variant="secondary" size="sm" onClick={() => void read.refetch()}>
                Try again
              </Button>
            </div>
          ) : !read.data ? (
            <Shapes rows={3} />
          ) : (
            <>
              <p className="m-0 text-body text-ink-2">{`${people.length} in this group`}</p>
              <div className="grid rounded-card bg-cloud px-4 shadow-edge">
                {people.map((p, i) => {
                  const line = p.agent ? `${p.agent.owner_name || 'Its owner'}’s agent` : p.role === 'admin' ? 'Admin' : 'Member'
                  return (
                    <div key={p.agent?.id ?? p.person ?? `p${i}`} data-testid="group-person" className="grid border-t border-line first:border-t-0">
                      <Row
                        className="border-t-0"
                        leading={
                          p.agent ? (
                            <Face agent={{ id: p.agent.id, name: p.agent.name }} size={40} />
                          ) : (
                            <span aria-hidden="true" className="grid size-10 place-items-center rounded-pill bg-cloud-2 font-semibold text-ink-2">
                              {initials(nameOf(p))}
                            </span>
                          )
                        }
                        title={nameOf(p)}
                        line={line}
                        action={p.agent ? <Chip>AI agent</Chip> : undefined}
                      />
                      {p.agent && device ? <AgentAsk device={device} group={group} agent={p.agent} owner={ownerOf(p.agent)} admin={admin} /> : null}
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      </Dialog>
    </>
  )
}
