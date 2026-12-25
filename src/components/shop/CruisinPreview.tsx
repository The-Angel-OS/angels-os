import React from 'react'
// Approved presentation fields only. Independent of the checkout catalog and draft API.
export const designs = [
  {
    "title": "Soul Van at Sunset",
    "copy": "A last stop before the sun slips below the Gulf.",
    "image": "https://pub-ed4eb11a0460494d9f2afc84c70e988c.r2.dev/pod-img-printify-6b28819fcee3df1e7e02744f.jpg",
    "sizes": [
      "XS",
      "S",
      "M",
      "L",
      "XL",
      "2XL",
      "3XL",
      "4XL",
      "5XL"
    ],
    "color": "White"
  },
  {
    "title": "Escape Crew",
    "copy": "Two people, three dogs and a very full back seat.",
    "image": "https://pub-ed4eb11a0460494d9f2afc84c70e988c.r2.dev/pod-img-printify-6b28819fcee3df1e7e02744e.jpg",
    "sizes": [
      "XS",
      "S",
      "M",
      "L",
      "XL",
      "2XL",
      "3XL",
      "4XL",
      "5XL"
    ],
    "color": "White"
  }
]
export function showCruisinPreview(domain:unknown, slug:unknown, page:number, filtered:boolean){
  return domain==='clearwater-cruisin.spacesangels.com' && slug==='clearwater-cruisin' && page===1 && !filtered
}
export function CruisinPreview(){
  return <section aria-labelledby="crew-heading" className="mb-8">
    <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Clearwater Cruisin’ · Collection 01</p>
    <h1 id="crew-heading" className="mt-2 text-3xl font-bold tracking-tight">Meet the road crew</h1>
    <p className="mt-2 mb-5">Preview only · These designs aren’t for sale yet. Sizes shown are a catalog snapshot.</p>
    <div className="grid gap-5 sm:grid-cols-2">
      {designs.map((d,i)=><article className="overflow-hidden rounded-2xl border bg-card" key={d.title}>
        <div className="relative bg-white">
          <img className="mx-auto aspect-square max-h-96 w-full object-contain" src={d.image} alt={d.title+' on a white unisex jersey T-shirt'} />
          <span className="absolute left-3 top-3 rounded-full bg-slate-950 px-3 py-1 text-xs font-semibold text-white">Preview</span>
        </div>
        <div className="p-5">
          <h2 className="text-xl font-semibold">{d.title}</h2>
          <p className="mt-1 text-sm">{d.copy}</p>
          <p className="mt-4 text-xs font-semibold uppercase tracking-wide">Unisex jersey tee · {d.color}</p>
          <a className="inline-block my-2 underline underline-offset-4" href={'/shop/preview/'+(i===0?'soul-van':'escape-crew')}>See the design up close</a>
          <ul aria-label="Catalog sizes" className="mt-2 flex flex-wrap gap-1">{d.sizes.map(s=><li key={s} className="rounded border px-2 py-1 text-xs">{s}</li>)}</ul>
        </div>
      </article>)}
    </div>
    <nav aria-label="More from the crew" className="mt-4 flex flex-wrap gap-5 font-medium underline underline-offset-4"><a href="/videos">Watch the crew on the road</a><a href="/community">Join the conversation</a></nav>
  </section>
}
