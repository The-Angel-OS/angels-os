type Clip={video:string;channel:string;slug:string;content:string;start_sec:number;end_sec:number;evidence:boolean;published_on:Date;score:number|null}
const lenses=[
  [/\b(radar|telemetry|infrared|sensor|satellite|instrument|air traffic)\b/i,'Instruments','Can we match a timestamp to an independent sensor record?'],
  [/\b(witness(?:ing|es)?|dual-perspective|testimony|eyewitness)\b/i,'Witness accounts','Were the accounts recorded independently before the witnesses compared notes?'],
  [/\b(lights?|clouds?|orbs?|sky|atmospheric|space weather)\b/i,'Sky conditions','What weather, aircraft or satellite records match the reported place and time?'],
  [/\b(documents?|archives?|declassified|records?)\b/i,'Paper trail','Can we find the original dated record and compare the surrounding text?'],
  [/./,'Source check','What is the earliest traceable source and what would contradict the account?']
] as const
const relevant=/\b(uaps?|ufos?|unidentified|sightings?|craft|anomal(?:ous|y|ies)|aerial|radar|extraterrestrial|orbs?|abduction|flying saucer|strange lights|alien[s]?)\b/i
export function shortlist(rows:Clip[],eligible:Set<string>,votes:Record<string,string>={}){
  const seen=new Set<string>(),channels=new Set<string>(),topics=new Set<string>()
  const ranked=rows.flatMap(row=>{
    const {video,channel,slug,start_sec:start,end_sec:end,evidence,score}=row
    const description=row.content.split(/ — (?:Platform|Creator):/)[0].slice(0,360)
    if(votes[video]==='covered'||!eligible.has(video)||!/^[-\w]{11}$/.test(video)||!channel||!/^[-\w]+$/.test(slug)||!evidence||
      !Number.isInteger(start)||start<0||end-start<12||!relevant.test(description)||score==null||!Number.isFinite(score)||score>=.8)return []
    const [,topic,question]=lenses.find(([re])=>re.test(description))||lenses[4]
    const [title,...rest]=description.split(' — ')
    return [{video,channel,title,topic,question,start,summary:rest.join(' — '),published:row.published_on,
      watch:'https://www.youtube.com/watch?v='+video+'&t='+start+'s',source:'https://uap.spacesangels.com/posts/'+slug,
      novelty:Math.round(100*(1-Math.max(0,score))),weight:score+(topic==='Source check'?.09:0)-(votes[video]==='useful'?.05:0)}]
  }).sort((a,b)=>a.weight-b.weight||a.video.localeCompare(b.video)||a.start-b.start)
  return ranked.filter(item=>{
    if(seen.has(item.video)||channels.has(item.channel)||topics.has(item.topic))return false
    seen.add(item.video);channels.add(item.channel);topics.add(item.topic)
    return true
  }).slice(0,3).map(({title,topic,question,start,summary,published,watch,source,novelty})=>({title,topic,question,start,summary,published,watch,source,novelty}))
}
