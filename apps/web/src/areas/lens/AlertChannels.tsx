import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type AlertChannel, agentBankApi } from './agentBankApi'

// AlertChannels.tsx — B28.66: where the workspace's alerts go (Lens B28.338). Each limit alert and unusual-spend alert
// raised after a channel is added is queued once for every channel — push to the owner's phones and browsers, a webhook
// signed with its own secret, or a Slack channel — and sent within a minute. Email needs an email integration, which
// is not connected yet, so it is not offered. B61.143: the card is AlertChannelsCard.tsx's on /agents; this keeps its reads.

const CHANNELS_KEY = ['alert-channels']
const DELIVERIES_KEY = ['alert-deliveries']

export const KIND_NAME: Record<AlertChannel['kind'], string> = {
  push: 'Push to your phones and browsers',
  webhook: 'Webhook, signed',
  slack: 'Slack',
}
export const URL_HINT: Partial<Record<AlertChannel['kind'], string>> = {
  webhook: 'https://your-server.example/alerts',
  slack: 'https://hooks.slack.com/services/…',
}

/** The channels, their deliveries, the picker's state and the add and remove calls: one for each drawing of the card. */
export function useAlertChannels() {
  const qc = useQueryClient()
  const channels = useQuery({ queryKey: CHANNELS_KEY, queryFn: agentBankApi.alertChannels })
  const deliveries = useQuery({ queryKey: DELIVERIES_KEY, queryFn: agentBankApi.alertDeliveries })
  const [kind, setKind] = useState<AlertChannel['kind']>('push')
  const [url, setURL] = useState('')
  const [secret, setSecret] = useState<AlertChannel | null>(null)
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: CHANNELS_KEY })
    void qc.invalidateQueries({ queryKey: DELIVERIES_KEY })
  }
  const add = useMutation({
    mutationFn: () => agentBankApi.addAlertChannel(kind, kind === 'push' ? '' : url.trim()),
    onSuccess: (c) => {
      setURL('')
      if (c.secret) setSecret(c)
      refresh()
    },
  })
  const remove = useMutation({ mutationFn: agentBankApi.removeAlertChannel, onSuccess: refresh })
  const list = channels.data?.channels ?? []
  const sent = deliveries.data?.deliveries ?? []
  const kindOf = (id: string, fallback: AlertChannel['kind']) => KIND_NAME[list.find((c) => c.id === id)?.kind ?? fallback]
  return { channels, kind, setKind, url, setURL, secret, setSecret, add, remove, list, sent, kindOf }
}
