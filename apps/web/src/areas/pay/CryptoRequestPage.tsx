import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { Card, Chip, Eyebrow, Facts, Money } from '@talyvor/ui/pocket'

import { useDocumentTitle } from '../../documentTitle'
import { ApiError } from '../../lib/api'
import { SiteFooter, SiteHeader } from '../../components/SiteChrome'
import { CopyButton } from '../chat/CopyButton'
import { QrCode } from '../lens/AgentMoneyWallet'
import { REQUEST_STATUS, networkName } from '../lens/AgentWalletActions'
import { formatWhen } from '../lens/format'
import type { CryptoPayRequest } from '../lens/agentBankApi'

// B48.26 — a request to be paid, as its shared link opens it (app.talyvor.com/request/{id}, Lens B48.10), signed out.
// OUTSIDE the AuthGate (App.tsx) for the same reason as an invoice's pay page: the payer may have no account here. Lens
// answers only what to pay, where, and whether it is still due — never whose agent asks — so the page shows the amount
// left, the network and the address, and the QR code a wallet app scans (its EIP-681 URI asks for what is left).
// Drawn in Pocket, as the invoice's pay page is (design/pocket s-pay-invoice). B57.292: the request as its white card —
// what it is for and the amount asked on one line, when it expires under them, then how far it is paid — and, while it
// is due, how to pay it in a card of its own, as s-pay-invoice's "Pay by transfer": the QR code, the address and Copy.

async function readRequest(id: string): Promise<CryptoPayRequest> {
  const path = `/api/public/crypto-requests/${encodeURIComponent(id)}`
  const res = await fetch(path, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new ApiError(res.status, path)
  return (await res.json()) as CryptoPayRequest
}

const due = (r: CryptoPayRequest) => r.status === 'open' || r.status === 'partial'

function Body({ id }: { id: string }) {
  const page = useQuery({ queryKey: ['crypto-request-page', id], queryFn: () => readRequest(id), retry: false, refetchInterval: 15_000 })

  if (page.isPending) return <p className="text-body text-ink-3">Reading the request…</p>
  if (page.isError) {
    const gone = page.error instanceof ApiError && page.error.status >= 400 && page.error.status < 500
    return (
      <>
        <h1 className="font-display text-display-1 font-extrabold text-ink">{gone ? 'This request isn’t available' : 'The request couldn’t be read'}</h1>
        <p className="mt-3 max-w-2xl text-reading text-ink-2">
          {gone
            ? 'The link may be mistyped or out of date. Ask whoever sent it for a new one.'
            : 'Talyvor didn’t answer just now, so nothing is shown rather than something stale. Try again in a moment.'}
        </p>
      </>
    )
  }

  const r = page.data
  const network = networkName(r.network)
  const headline = due(r) ? (
    <>
      Pay <Money minor={r.remaining_minor} currency={r.token} />
    </>
  ) : r.status === 'expired' ? (
    'This request has expired'
  ) : (
    'Paid, thank you'
  )
  const facts = [
    ...(r.received_minor > 0 ? [{ label: 'Paid so far', value: <Money minor={r.received_minor} currency={r.token} /> }] : []),
    ...(due(r) ? [{ label: 'Left to pay', value: <span data-testid="request-left"><Money minor={r.remaining_minor} currency={r.token} /></span> }] : []),
    { label: 'Token', value: r.token },
    { label: 'Network', value: network },
  ]
  const [stands, tone] = REQUEST_STATUS[r.status]
  return (
    <>
      <Eyebrow>A request to be paid</Eyebrow>
      <h1 className="mt-3 font-display text-display-1 font-extrabold text-ink" data-testid="request-headline">
        {headline}
      </h1>

      <Card tone="white" className="mt-4" data-testid="request-page">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <b className="min-w-0 whitespace-pre-wrap text-reading font-bold text-ink">{r.memo || 'A request to be paid'}</b>
            <Chip tone={tone} data-testid="request-status">
              {stands}
            </Chip>
          </span>
          <b className="font-figure text-pocket-balance-sm font-extrabold text-ink" data-testid="request-asked">
            <Money minor={r.amount_minor} currency={r.token} />
          </b>
        </div>
        <p className="text-body text-ink-3">
          {r.status === 'expired' ? 'Expired' : 'Expires'} <span className="font-figure">{formatWhen(r.expires_at)}</span>
        </p>
        <Facts className="mt-3" facts={facts} />
      </Card>

      {due(r) ? (
        <Card className="mt-4 grid content-start gap-3" data-testid="request-pay">
          <h2 className="font-display text-head font-bold text-ink">Pay to</h2>
          <div className="flex flex-col gap-4 wide:flex-row wide:items-start">
            <QrCode text={r.uri} label={`QR code to pay ${r.memo || 'this request'}`} className="h-48 w-48" />
            <div className="grid min-w-0 flex-1 content-start gap-3">
              <span className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 break-all font-figure text-body text-ink" data-testid="request-pay-to">
                  {r.pay_to}
                </span>
                <CopyButton text={r.pay_to} label="Copy the address" />
              </span>
              <p className="text-body text-ink-2">
                Scan the code with your wallet app, or send {r.token} on {network} to this address. Money sent on another network is lost.
              </p>
            </div>
          </div>
        </Card>
      ) : null}
    </>
  )
}

export function CryptoRequestPage() {
  useDocumentTitle('A request to be paid')
  const { id = '' } = useParams()
  return (
    <div data-design="pocket" className="flex min-h-full flex-col bg-page text-ink">
      <SiteHeader />

      <main className="flex-1">
        {/* pocket.css .ssec.narrow: one narrow column. */}
        <div className="mx-auto w-full max-w-4xl px-gutter pt-14">
          <Body key={id} id={id} />
        </div>
      </main>

      <SiteFooter />
    </div>
  )
}
