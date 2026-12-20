import { DurableObject } from 'cloudflare:workers'
import { propose,checks } from './policy.mjs'

// Service binding only. Never forward credentials, arbitrary commands or repository access.
export class Lab extends DurableObject {
  async run(edit) {
    const {path,candidate}=propose(edit)
    const box=this.ctx.container
    if (!box || box.running) throw Error('Fresh sandbox required')
    box.start({image:'cloudflare/debian-trixie',entrypoint:['sleep','45'],enableInternet:false})
    try {
      const setup=await box.exec(['node','-e',
        "const fs=require('node:fs');fs.writeFileSync('/tmp/candidate.mts',process.argv[1]);fs.writeFileSync('/tmp/check.mjs',process.argv[2])",
        '--',candidate,checks(path)])
      if ((await setup.output()).exitCode!==0) throw Error('Setup failed')
      const test=await box.exec(['timeout','10','node','--max-old-space-size=64','--permission','--allow-fs-read=/tmp','/tmp/check.mjs'])
      const {exitCode}=await test.output()
      return {path,before:edit.before,after:edit.after,exitCode,reviewRequired:true}
    } finally { await box.destroy() }
  }
}
export default {
  async fetch(request,env) {
    if (request.method!=='POST' || new URL(request.url).pathname!=='/review') return new Response(null,{status:404})
    const text=await request.text()
    if(text.length>24000)return new Response(null,{status:413})
    const lab=env.LAB.get(env.LAB.idFromName('guardian-serial'))
    return Response.json(await lab.run(JSON.parse(text)))
  }
}
