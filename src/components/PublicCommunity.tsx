import Link from 'next/link'
import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { publicCommunity } from '@/services/publicCommunity'

export async function PublicCommunity() {
  const request = await headers()
  const payload = await getPayload({config})
  const board = await publicCommunity(payload, request.get('host') || '')
  const {user} = await payload.auth({headers:request})
  const destination = board ? '/dashboard/spaces/'+board.space+'/main' : '/dashboard'
  return <section className="mx-auto max-w-3xl px-5 py-12">
    <header className="rounded-2xl bg-slate-950 p-7 text-white">
      <p className="text-sm font-medium tracking-wide text-teal-300">{board?.name || 'The Angel OS'} · Public board</p>
      <h1 className="mt-2 text-4xl font-bold">Community</h1>
      <p className="mt-3 max-w-xl text-slate-200">{board
        ? 'Read what people have shared with visitors. Sign in to join the conversation in Community / main.'
        : 'This portal has no public Community channel yet.'}</p>
      {board && <Link prefetch={false} className="mt-6 inline-block rounded-lg bg-teal-300 px-5 py-3 font-semibold text-slate-950"
        href={user ? destination : '/login?redirect='+encodeURIComponent(destination)}>
        {user ? 'Open Community / main' : 'Sign in to join'} →</Link>}
    </header>
    {board && <div className="my-8">
      <h2 className="text-xl font-semibold">Public messages</h2>
      {board.notes.length === 0 && <p className="mt-3">No public messages yet. You can be the first to introduce yourself.</p>}
      {board.notes.map(({text,date},i)=><article key={date+i} className="border-b py-5">
        <time className="text-xs opacity-75" dateTime={date}>{date.slice(0,16).replace('T',' ')} UTC</time>
        <p className="mt-2 whitespace-pre-wrap break-words">{text}</p>
      </article>)}
      <details className="mt-5 rounded-lg border p-4">
        <summary className="cursor-pointer font-medium">How to share a public message</summary>
        <p className="mt-3">In Community / main, start a new message with <code>[public]</code> followed by a space and up to 1,200 characters. Anyone can read that text. Leave out personal information. Remove the prefix to withdraw it from this board.</p>
        <p className="mt-2">The board shows up to 20 notices from the latest 100 eligible messages. The board omits author profiles and attachments.</p>
      </details>
    </div>}
    <nav aria-label="Explore the portal" className="mt-8 flex flex-wrap gap-5 border-t pt-5 text-sm font-medium underline underline-offset-4">
      <Link href="/learn">Operator guide</Link><Link href="/dashboard/learn">App map</Link>
      <Link href="/dashboard/docs">Documentation</Link><Link href="/posts">Portal news</Link>
      <a href="https://www.spacesangels.com/posts/captains-log-the-open-door">Captain’s Log</a>
    </nav>
  </section>
}
