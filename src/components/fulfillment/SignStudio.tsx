'use client'
import { useState } from 'react'

export function SignStudio(){
  const [name,setName]=useState('Edgewater Drive')
  const [width,setWidth]=useState(600)
  const [dark,setDark]=useState(true)
  const title=name.trim().toUpperCase()
  const valid=/^[A-Z0-9 .'-]{1,24}$/.test(title)&&/[A-Z0-9]/.test(title)
  const label=valid?title:'YOUR STREET'
  const ink=dark?'#fff4d2':'#392012'
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${width/4}mm" viewBox="0 0 600 150">
    <rect width="600" height="150" rx="14" fill="${dark?'#134d44':'#eaba7c'}"/>
    <rect x="8" y="8" width="584" height="134" rx="9" stroke="${ink}" stroke-width="3" fill="none"/>
    <circle cx="24" cy="75" r="4" fill="${ink}"/><circle cx="576" cy="75" r="4" fill="${ink}"/>
    <text x="300" y="96" text-anchor="middle" font-weight="bold" font-size="62" textLength="${Math.min(510,label.length*40)}" lengthAdjust="spacingAndGlyphs" font-family="Georgia,serif" fill="${ink}">${label}</text>
  </svg>`
  const url='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
  return <details className="mb-6 rounded-xl border p-5">
    <summary className="cursor-pointer font-semibold">Design a wooden street sign</summary>
    <div className="mx-auto mt-5 max-w-xl space-y-4">
      <img alt={label+' sign preview'} src={url} width="600" height="150" className="w-full shadow-lg rounded-xl"/>
      <label className="block">Street or family name
        <input value={name} maxLength={24} onChange={e=>setName(e.target.value)} className="mt-1 w-full border rounded bg-background p-2"/>
      </label>
      {!valid&&<p role="alert">Use letters A–Z, numbers, spaces, periods, apostrophes or hyphens.</p>}
      <div className="flex flex-wrap items-center gap-4">
        <select aria-label="Sign dimensions" className="border p-2 bg-background rounded" value={width} onChange={e=>setWidth(Number(e.target.value))}>
          {[400,600,800].map(w=><option key={w} value={w}>{w} × {w/4} mm</option>)}
        </select>
        <label><input type="checkbox" checked={dark} onChange={e=>setDark(e.target.checked)}/> Forest green</label>
        {valid&&<a download={'street-sign-'+width+'mm.svg'} href={url} className="underline font-medium">Download proof</a>}
      </div>
      <p className="text-sm">Your design stays on this device. This proof is for a quote. A woodworker must confirm materials, mounting, lettering and price before fabrication.</p>
    </div>
  </details>
}
