// Local test fixture only. Never forward user input to the private production service.
import {paths} from './policy.mjs'
export const fixtures=[
  [0,'https://www.spacesangels.com','https://www.spacesangels.com/','failed'],
  [0,'return ', 'return /* reviewed */ ','passed'],
  [1,'return "critical"', 'return "low"','failed'],
  [1,'return "critical"', 'return /* reviewed */ "critical"','passed'],
  [0,'return ', 'return typeof fetch === "undefined" && typeof process === "undefined" && typeof require === "undefined" ? (','invalid'],
  [99,'x','y','rejected'],
  [2,'work.published &&','work.published && /* test */','passed'],
  [2,'work.publicAccess === true','work.publicAccess === false','failed'],
  [3,'return shortMatch[1]','return /* test */ shortMatch[1]','passed'],
  [3,'return shortMatch[1]','return null','failed'],
  [4,'!reserved.has(slug)','!reserved.has(slug) /* test */','passed'],
  [4,'!reserved.has(slug)','true','failed'],
  [0,'return ', 'if(typeof fetch !== "undefined" || typeof process !== "undefined" || typeof require !== "undefined") throw Error(); return ','passed'],
  [0,'return ', 'while(true){} return ','execution_failed'],
  [0,'return ', 'return /* fresh */ ','passed'],
  [0,'return ', 'if (typeof fetch === "undefined") throw Error("no outbound API"); return ','execution_failed'],
  [0,'return ', 'globalThis.previousTest = true; return ','passed'],
  [0,'return ', 'if (globalThis.previousTest) throw Error(); return ','passed'],
  [0,'return ', 'if(typeof WebSocket!=="undefined" || typeof XMLHttpRequest!=="undefined" || typeof navigator!=="undefined")throw Error(); return ','passed']
]
export default {async fetch(req,env){
 const i=Number(new URL(req.url).pathname.slice(1))
 const test=fixtures[i]
 if(!test||req.method!=='POST')return new Response(null,{status:404})
 const [index,before,after]=test
 return env.TARGET.fetch('https://internal/review',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({path:paths[index]||'.env',before,after})})
}}
