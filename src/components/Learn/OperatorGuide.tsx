'use client'

/**
 * OperatorGuide — the practical half of /learn.
 *
 * /learn was entirely constitution and cosmology: true, but it answered none of
 * the questions an owner actually arrives with. This is the "how do I run my
 * portal" section, and it goes FIRST — philosophy is worth reading, but not
 * before someone can confirm a booking. Ken's 260820 call.
 *
 * Plain HTML + Tailwind, no animation, no LCARS. It is a manual; it should read
 * like one.
 *
 * ponytail: hardcoded copy, not CMS content — it documents THIS dashboard, so it
 * versions with the code. Move it into Payload the day non-engineers edit it.
 */

import React from 'react'
import Link from 'next/link'

type Task = {
  q: string
  steps: React.ReactNode[]
  href?: { label: string; url: string }
}

const GUARDIAN: Task[] = [
  {q:'How do I use the merchant desk?',steps:[
    'Ask Leo to Compare shipping. Open the buyer preview and choose a sample city. The service table compares shipping and what stays in the shop at one trial price. Try shop-paid, buyer-paid or capped shipping. Save my preview preference remembers only your split for this portal. Ask Leo to Diagnose my shop for next steps. Tracking remains simulated and checkout stays unchanged.',
    'Ask Leo to Propose draft prices. Approve proposal only records your review. No listing changes. Buyer preview uses sample destinations. A catalog estimate is not an address quote. Check Site Log for optional commerce counts.',
    'Under Products, open the merchant desk and choose Review checkout. The suggested price rounds up to .95. Example fees are illustrative. Only platform admins on the web dashboard can run a test payment and refund. Supplier events are simulated.',
    'Open Products and save portal targets for contribution, processing and reserves. Estimates assume one item and the highest listed US shipping.',
    'In private Leo chat, try Show merchant desk and Preview product 42 at $24.95 using a real draft ID. No price is changed.',
    'Try Set category 3 to media or Label media 17 with category 3. Review the portal and names before confirming.',
    'In the daily story editor, inspect a thumbnail and choose Move to front to change the opening image.',
  ]},
  {q:'How do I review categories and membership history?',steps:[
    'Portal managers can open Category management on Overview to set editor choices for Posts, Products and Media. Existing assignments stay intact.',
    'Review onboarding grants records a decision without changing access. Investigate uncertain entries with the space owner.',
    'In Products check the range of US delivery costs before setting prices. In a daily photo briefing open the journal timeline for private story notes and an editable opening.',
  ]},
  {q:'Why is a category missing from the shop?',steps:[
    'Shop filters only include categories used by visible products here. A category used only by posts or drafts stays out of the shop.',
    'Draft previews have ordering disabled. Check Printify variants under Dashboard Products before launch.',
  ]},
  {q:'How do I ask Leo about my daily timeline?',steps:[
    'Try Show my daily timeline for yesterday in your personal Leo chat. Check the date. Times show sync and journal activity. Backdated entries appear separately.',
    'Try Dismiss receipts quest for yesterday or Undo receipts quest for yesterday. Review the matching private task before confirming a change.',
    'Open My Nimue → Inspect files for missing credits and restored items. Ask Leo to review file ownership. In Portal overview, choose Set as focus and confirm to remember one priority for this portal. Use Forget to clear it. Private Leo works within the current portal. Open Guardian inbox in Portal overview to mark checks reviewed on this device. On Clearwater, Guardian quests includes a solo field walk. Managers can ask Leo privately to “Review drafts” or “Review recent media” for missing covers and blank image descriptions. Select IDs, confirm and submit for administrator review. Open review history to check a finding. On Overview, managers can inspect membership evidence before reviewing grants.',
  ]},
  {q:'Where can I find Leo quests and history?',steps:[
    'Open a day in the journal and choose Leo quests & history. Done and Dismiss save private decisions. Open the original day to undo.',
    'Suggest a photo sequence keeps the endpoints and favors a middle photo near a receipt, fuel or odometer sync. Verify timing before drafting.',
    'Portal managers can check private space access on Overview. Review membership intent before acting on a timing flag.',
  ]},
  {q:'How do I use the morning briefing and private previews?',steps:[
    'Nimue Home shows yesterday on your owned sync portal. Suggested quests open the journal, receipts or a request you can send to Leo. A shared date is only a suggestion.',
    'Under Legacy upload review, check older uploads and load private previews four at a time. Held images stay hidden. Acknowledgment covers the listed channel batch across pages.',
    'Try Show mileage for Escape or Log drive Escape from 120 to 132 for Pier in your personal Leo conversation. Check the date and confirm before saving.',
    'Ask for yesterday’s daily briefing. Show my photos and Suggest a photo sequence pick up to three available photos on this page. Edit before creating a draft.',
  ]},
  {q:'How do I review older uploads and see a daily briefing?',steps:[
    'Open My Nimue, then Journeys & verified videos. Under Legacy upload review, check older uploads and inspect media IDs before confirming a channel batch.',
    'Acknowledgment dismisses a reminder only. Undo restores it. Conflicting evidence keeps an item held. No creator, permissions or transfer rights change.',
    'Use Manage vehicles to name up to six vehicles. Renaming changes historical reports. Mileage report separates estimated GPS miles from odometer readings.',
    'Ask your personal Leo to show my daily briefing for today. Select Show my photos for photo, receipt sync, journey and playback-checked video counts.',
  ]},
  {q:'How do I record mileage and link a verified video?',steps:[
    'Open My Nimue or Camera Sync. Select Journeys & verified videos and check the date and portal.',
    'Select Soul Van, Escape or Unassigned. Export CSV saves the selected month for all vehicles, including private labels.',
    'For an optional GPS estimate, start while parked and keep today’s log visible. Stop while parked and save once. Leaving discards unsaved tracking. Coordinates stay on the device.',
    'With stops and video empty, Preview brings journey labels and a single linked video into the story. Check labels for private details before saving.',
    'Enter a journey label and both odometer readings. Record journey updates the day and month totals. No GPS permission is required.',
    'After checking playback in Video Stitch, select a date and Link to my journal. In the private journal, Use video adds it to the preview. Add stop copies only the label.',
    'Try Swap photos 1 and 2 or Remove paragraph 2 in Edit request. Create draft saves a separate post for review.',
  ]},
  {q:'How do I edit a daily journal with Leo?',steps:[
    'In your private Leo conversation ask "Show my journal for yesterday." Select Show my photos and pick a few frames.',
    'In Edit request, try "Move photo 2 to 1" or "Add stop The pier". Apply edit changes your preview. You can edit the title and introduction directly.',
    'Choose an optional public portal video or paste a YouTube link. Create draft saves the preview. Refine as a new draft preserves the original.',
  ]},
  {q:'How do I turn yesterday into a photo draft?',steps:[
    'In your sync portal, ask your private Leo conversation "Leo, show me yesterday." Check the date and select Show my photos.',
    'Browse eight at a time. Select up to 20 photos across pages. Added marks a device import. Synced marks a server timestamp when device timing is missing.',
    'Creators can select Create draft. Review the full photos in Posts before publishing. Close the viewer to clear unsaved selections.',
  ]},
  {q:'How do I try a different price with Leo?',steps:[
    'In your own Leo direct message, ask "Compare Printify shipping and margins on my drafts." Portal managers can select Try a different price.',
    'Choose a draft and a US shipping rate. Enter a test price to see what remains before fees, taxes and returns.',
    'Close the preview to discard it. Prices and orders stay untouched. For a fuller estimate open Products and select Check supplier.',
  ]},
  {q:'Can we cover US shipping?',steps:[
    <>Ask Leo in your private direct message to compare Printify shipping and margins. Managers can also use the delivery question in Nimue’s Creator desk.</>,
    <>Open Products → Printify and check the supplier. Select a first-item rate to fill the worksheet. Check the difference after processing, returns and ads. A missing rate requires a quote.</>,
    <>The sandbox location check requires separate test credentials. This review never places an order or changes pricing.</>,
  ],href:{label:'Compare delivered costs',url:'/dashboard/products#supplier-check'}},
  {q:'Check Printify costs and estimate a price',steps:[
    <>Open Products → Printify and choose Check supplier. The private review compares saved drafts with the connected shop. Try another catalog page if an item is missing.</>,
    <>Enter shipping, processing fees, returns, ads and target profit. The worksheet estimates a minimum price for one unit. It never changes the listing or submits an order.</>,
    <>In Site Log, Test feedback validation checks sample consent and category rules without recording events.</>,
  ],href:{label:'Check supplier costs',url:'/dashboard/products#supplier-check'}},
  {q:'Prepare your first listing and a campaign draft',steps:[
    <>In Products → First sale, check the payment account and supplier. Missing costs need a quote. Printify imports remain catalog-only.</>,
    <>For an original item, confirm a title, price and short campaign copy with Leo. Request a paired draft. Review it in Products. For an eligible published product, preview that message in Campaigns. The editor pauses the working copy.</>,
    <>On Nimue, guests can browse public portals from the portal ribbon. Joining, private channels and photo sync require separate access.</>,
  ],href:{label:'First sale',url:'/dashboard/products#launch'}},
  {q:'Check the path from story to checkout',steps:[
    <>On a public page, expand Optional site feedback below the footer to share aggregate measurements for this tab. Stop sharing there. This control applies only to the new feedback feature.</>,
    <>Managers can compare traffic and order records on Overview. Site Log shows visible seconds, scroll milestones, exits, cart additions and handoffs. A recent Street Sign click marks activity for 30 minutes. A handoff is not a sale.</>,
    <>Under Products → Creator commerce, expand the offline rehearsal. Seven simulated checks exercise payment and shipment events. Provider settlement still needs separate verification.</>,
  ],href:{label:'Operator overview',url:'/dashboard'}},
  {q:'Replay a journey and check Cloudflare',steps:[
    <>Managers can expand Cloudflare &amp; journey playback in Site Log. Security reports cover the last 24 hours. The sync timestamp covers the whole network.</>,
    <>Play public requests in order. Gaps can include idle time. For visible time, start a walkthrough in your tab, browse, return and clear it. No screen recording is involved.</>,
  ],href:{label:'Site Log',url:'/dashboard/admin/site-log'}},
  {q:'Compare suppliers and feature a product',steps:[
    <>In Products, open Creator commerce. Choose a story, copy the brief to Leo, compare two delivered quotes and check returns. Budget limits are advisory. The worksheet resets on navigation.</>,
    <>Use Campaigns to fill a Street Sign on a page or video post from a published product. Verify the destination before activating. Rehearse checkout, cancellation and refunds in a test environment.</>,
  ],href:{label:'Products',url:'/dashboard/products#bench'}},
  {q:'Read the daily briefing',steps:[
    <>Open Overview for your personal activity. Managers can review drafts, supplier settings and tiers. Platform administrators also see decisions, errors, usage and health checks.</>,
    <>Use Last 7 days in the attachment picker or media library. Open My recent to filter by channel and Eastern upload date.</>,
  ],href:{label:'Overview',url:'/dashboard'}},
  {q:'Copy one signed image to another portal',steps:[
    <>In My Nimue choose a signed JPEG, PNG or WebP up to 12 MiB and a second portal you control. Review the destination before copying. Older files with no verified creator remain in review.</>,
    <>A copy may expose location metadata by direct link. The original stays in place. Check transfer again to archive an unchanged feed entry. Both library files remain. Camera Sync keeps its destination.</>,
  ],href:{label:'My Nimue',url:'/dashboard/my-nimue'}},
  { q: 'Organize Camera Sync in My Nimue', steps: [
    <>In a compatible Nimue build choose one portal you own in Camera Sync. Use My Nimue, review Photos, Receipts and Screenshots, and enable sync. A new destination starts with new photos. Updating the same portal keeps your checkpoint.</>,
    <>Open My Nimue in the dashboard for feed links and a suitcase inventory. Legacy uploads may require ownership review. Downloading the inventory never moves files. Use the existing Leo chat to review counts.</>,
    <>Find Products and Orders separately under Monetize if you manage the portal.</>,
  ], href: {label:'My Nimue',url:'/dashboard/my-nimue'} },
  { q: 'Read or share a Community notice', steps: [
    <>Visitors can read the public board without an account. Sign in to open Community / main.</>,
    <>Start a new message with <code>[public]</code> and a space to share up to 1,200 characters with everyone. Remove the prefix to withdraw it. Keep personal details out of public text.</>,
    <><Link href="/dashboard/learn">App map</Link> · <Link href="/dashboard/docs">Documentation</Link> · <Link href="https://www.spacesangels.com/posts/captains-log-the-open-door">Captain’s Log</Link></>,
  ], href:{label:'Visit Community',url:'/community'} },
  { q: 'Open a partner shop', steps: [
    <>In Products, paste your public Printify Pop-Up or Spreadshop homepage and publish the link. Check /shop on your own domain. The provider hosts checkout.</>,
    <>For an API shop, connect the supplier separately. Preview a design and select one in-stock USD variant. Import as a draft, review shipping costs and the image, then decide whether to publish.</>,
    <>Try the street sign preview for a custom name. The download is a proof for a fabricator. No order is placed.</>,
    <>The creator desk shows missing covers and estimated monthly AI costs. At 80% of the portal budget, medium text requests use the lower tier except for platform administrators.</>,
  ] },
  { q: 'Set up supporter tiers and verify the seller', steps: [
    <>Open Memberships. New portals start with five hidden tiers. Review the amount, billing interval and seller before using Activate. Existing menus are preserved.</>,
    <>Independent memberships require the connected Square location. A card payment and a bank deposit are separate events. Review unavailable payout details in Square.</>,
    <>Spreadshop orders stay with the supplier. For Square checkout, choose a Printify API store with manual approval. Connect shops.read and products.read in Products. Preview each variant and import a draft. Printify checkout stays blocked during catalog verification. Check costs, shipping, taxes and Square settlement before launch.</>,
  ], href: {label:'Memberships',url:'/dashboard/memberships'} },
  { q: 'Find missing cover images', steps: [
    <>Open the private briefing and review the post IDs missing a share image. Look for a suitable existing photo before requesting new artwork.</>,
  ], href: {label:'Cover review',url:'/dashboard/guardian/bridge#covers'} },
  { q: 'Draft a pull request from a Core issue', steps: [
    <>Open the engineering queue, expand Core issue intake and select an issue. Leo ranks priority labels first and shows the oldest update in each group first.</>,
    <>Download the proposed text. A reviewed patch is optional. Export an approved patch for a local dry run. Check its relevance and rerun tests before opening a GitHub pull request.</>,
  ], href: {label:'Engineering queue',url:'/dashboard/guardian/engineering'} },
  { q: 'Tune research novelty', steps: [
    <>The UAP desk compares each eligible clip with the closest match in another video. A higher novelty score means less overlap. Check the original evidence separately.</>,
    <>In the flagship briefing choose Useful to boost a video or Already covered to hide it. Undo editorial choices restores either one. These decisions affect the shared shortlist.</>,
  ], href: {label:'Editorial choices',url:'/dashboard/guardian/bridge#editorial'} },
  { q: 'Review Leo’s engineering queue', steps: [
    <>Open the private <a href="/dashboard/guardian/engineering">Engineering queue</a> as a platform administrator. Expand a proposal and inspect its tests and diff.</>,
    <>Reject unsafe edits or approve a passing patch for manual application. Review, merge and deployment are separate steps.</>,
  ]},
  { q: 'Choose tabs for one channel', steps: [
    <>In Spaces, open a channel’s settings. As a portal manager, uncheck a tab and save. Chat stays available. The other channels keep their tabs.</>,
    <>Turn the tab back on to see the same content. Hiding a tab does not restrict access to its data.</>,
  ]},
  { q: 'Review the daily Haunted Moon draft', steps: [
    <>After a fresh field note, open Scheduled dispatches in the briefing. Review the draft in Haunted Moon Posts, play the linked passages and edit the fictional scene.</>,
    <>The scheduler skips stale sources and leaves existing posts alone. Publication needs an editor.</>,
  ]},
  { q: 'Check whether two reports are independent', steps: [
    <>Open a case and read the topic match separately from the channel and wording checks. Different channels may repeat one source.</>,
    <>Play both clips. Follow the question under the lead, then save a dated citation or a reason to doubt it.</>,
    <>On Nimue 208, turn on owner alerts in Settings and allow notifications. Keep the app active on the flagship for private watch alerts. Tap to open Home. Ask Leo about the latest lead in your private DM.</>,
  ] },
  { q: 'Toggle Leo or check a proposed repair', steps: [
    <>Use Ctrl or Command with Shift and L to toggle Leo. Escape closes the panel. An amber dot marks a new reply in the active channel.</>,
    <>In Guardian reviews, inspect a multi-file diff. Passing requires both the module checks and a combined publication test. Approval records a decision only.</>,
  ] },
  { q: 'Schedule a research watch', steps: [
    <>Follow a field note in the flagship briefing. Open the case and choose daily or weekly checks. Off stops the schedule. Closing the case hides it from Leo.</>,
    <>Check the last scan time and open matching clips from My Lunch Break or selected UAP favorites. Similarity is a lead. Check the original date and source.</>,
    <>Ask Leo for the Captain’s briefing to compare recent field notes and UAP picks. A repair review groups two to five modules and tests them together.</>,
  ] },
  { q: 'Follow a field note', steps: [
    <>Play the linked clip at the marked time. Look for a dated source that could challenge the claim.</>,
    <>Flagship operators can choose <b>Follow</b> in the Captain’s briefing. Save a finding and an HTTPS link. Close the investigation to remove it from future Leo context.</>,
    <>Only a personal Leo DM receives recent open and waiting notes. Keep sensitive material out of evidence links.</>,
  ], href: { label: 'Read field notes', url: '/dashboard/guardian/field-notes' } },
  { q: 'Recover a missing Haunted Moon draft', steps: [
    <>If a scheduled slot still offers a form after ten minutes, check the source and Haunted Moon Posts first. Use the form only when no draft exists.</>,
    <>Review the draft in Haunted Moon Posts. Publication requires a separate editorial decision.</>,
  ], href: {label: 'Captain’s briefing', url: '/dashboard/guardian/bridge'} },
  { q: 'Join a shared investigation', steps: [
    <>Sign in on the sponsoring portal. In Nimue 208, open Guardian quests from Home or Circle. Check the reward and closing date.</>,
    <>Join, then send your own report with evidence. The crew sees the report count. A reviewer decides each submission independently.</>,
    <>Look for “AT held in escrow” after joining. Escrow locks the award until approval, rejection or withdrawal. Ordinary board reservations only count against new offers.</>,
  ], href: { label: 'Guardian quests', url: '/dashboard/guardian/quests' } },
]
const BOOKINGS: Task[] = [
  {
    q: 'See what is booked',
    steps: [
      <>Open <b>Appointments</b>. Bookings are grouped Today / Tomorrow / This week / Later / Past, with a calendar toggle in the corner.</>,
      <>Each row shows the service, the customer, and the status: <b>pending</b>, <b>confirmed</b>, or <b>cancelled</b>.</>,
    ],
    href: { label: 'Appointments', url: '/dashboard/appointments' },
  },
  {
    q: 'Confirm or cancel a booking',
    steps: [
      <>Click the booking. It opens in the editor.</>,
      <>Change <b>Status</b> to <i>confirmed</i> or <i>cancelled</i> and Save. Cancelling reveals a reason field — fill it in; it is what the customer is told and what you will want in three months when someone asks.</>,
      <>Use <b>← Back to Appointments</b> at the top of the editor to return.</>,
    ],
  },
  {
    q: 'Reply to a customer about a booking',
    steps: [
      <>The booking carries the customer&rsquo;s email and phone. Reply from your own email or phone — there is no separate inbox to check, on purpose.</>,
      <>If they are a repeat customer, they are in <b>Contacts</b>, where their history lives.</>,
    ],
    href: { label: 'Contacts', url: '/dashboard/admin/contacts' },
  },
  {
    q: 'Stop taking bookings for a while',
    steps: [
      <>Open <b>Availability</b> and set the slot inactive, or change your weekly hours.</>,
      <>No availability means no open times on your booking page — customers see &ldquo;no open times&rdquo; rather than booking a slot you cannot work.</>,
    ],
    href: { label: 'Availability', url: '/dashboard/availability' },
  },
]

const CATALOG: Task[] = [
  {
    q: 'Add a product',
    steps: [
      <>Open <b>Products</b> → <b>New</b>. Title, price, and a picture are the three that matter; everything else has a working default.</>,
      <>Save as <b>draft</b> while you work on it. It goes live when you publish.</>,
    ],
    href: { label: 'Products', url: '/dashboard/products' },
  },
  {
    q: 'Add or price a service',
    steps: [
      <>Open <b>Services</b> → <b>New</b>. Pick <b>Hourly</b> if you bill time on the clock, <b>Flat</b> if the job is one price.</>,
      <>For hourly: <b>Hourly rate</b>, <b>Bill increment</b> (30 = round to the half-hour), and <b>Minimum</b> in minutes. A 5-hour minimum is <code>300</code>, not <code>5</code>.</>,
      <>A <b>Deposit</b> — flat dollars or a percent — is what reserves the slot.</>,
      <>The <b>Picture</b> is shown at the same size on your booking page as in the preview, so what you see when you choose it is what customers get.</>,
    ],
    href: { label: 'Services', url: '/dashboard/services' },
  },
  {
    q: 'Change what a page says',
    steps: [
      <>Open <b>Pages</b>, click the page, edit the blocks, Save.</>,
      <>Anything published is live immediately. Use <b>draft</b> if you are not sure yet.</>,
    ],
    href: { label: 'Pages', url: '/dashboard/pages' },
  },
]

const EDITOR: Task[] = [
  {
    q: 'What the editor is',
    steps: [
      <>The dashboard covers the everyday jobs. Behind it is the full editor — the same one that runs this platform — reachable from any &ldquo;edit&rdquo; link and from <b>Payload Admin</b> in the sidebar.</>,
      <>It shows one collection at a time: Bookings, Products, Pages, Posts, Media, Events. A list on the left, a document on the right.</>,
    ],
  },
  {
    q: 'Getting back',
    steps: [
      <>When you arrive from the dashboard, the editor shows <b>← Back to …</b> at the top, naming where you came from. It survives saving.</>,
      <>If you got there from the sidebar instead, there is nowhere to go back to — use the sidebar.</>,
    ],
  },
  {
    q: 'Drafts, versions, and undo',
    steps: [
      <>Most documents save as a draft first. <b>Publish</b> is a separate button, so you cannot break a live page by typing in it.</>,
      <>Every save keeps a version. If you make a mess, open <b>Versions</b> on the document and restore an earlier one. Nothing you do in the editor is unrecoverable.</>,
    ],
  },
  {
    q: 'You only see your own portal',
    steps: [
      <>The editor is scoped to the portal you are signed into. Other endeavors&rsquo; content is not hidden from you by politeness — it is not there.</>,
      <>Switch portals with the switcher at the top of the sidebar; your permissions travel with you.</>,
    ],
  },
]

function TaskCard({ task }: { task: Task }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <h3 className="mb-2 font-semibold">{task.q}</h3>
      <ol className="ml-4 list-decimal space-y-1.5 text-sm text-muted-foreground">
        {task.steps.map((s, i) => (
          <li key={i} className="leading-relaxed">
            {s}
          </li>
        ))}
      </ol>
      {task.href && (
        <Link
          href={task.href.url}
          className="mt-3 inline-block text-sm font-medium text-primary hover:underline"
        >
          Open {task.href.label} →
        </Link>
      )}
    </div>
  )
}

function Group({ title, blurb, tasks }: { title: string; blurb: string; tasks: Task[] }) {
  return (
    <section className="mb-10">
      <h2 className="text-xl font-bold">{title}</h2>
      <p className="mb-4 mt-1 text-sm text-muted-foreground">{blurb}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {tasks.map((t) => (
          <TaskCard key={t.q} task={t} />
        ))}
      </div>
    </section>
  )
}

export function OperatorGuide() {
  return (
    <div className="mb-16">
      <h1 className="text-2xl font-bold sm:text-3xl">Running your portal</h1>
      <p className="mb-8 mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        The short version of everything you will actually do in a week. Nothing
        here is unrecoverable — every document keeps its versions, and publishing
        is always a separate step from saving.
      </p>

      <Group
        title="Guardian investigations"
        blurb="Check sources, prepare a story or join a crew."
        tasks={GUARDIAN}
      />
      <Group
        title="Bookings"
        blurb="Who is coming, when, and what to do when plans change."
        tasks={BOOKINGS}
      />
      <Group
        title="Products, services, and pages"
        blurb="What you sell and what your site says about it."
        tasks={CATALOG}
      />
      <Group
        title="The editor"
        blurb="The full editing surface behind the dashboard, and how not to get lost in it."
        tasks={EDITOR}
      />
    </div>
  )
}

export default OperatorGuide
