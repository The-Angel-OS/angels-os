import {createHmac} from 'node:crypto'

// Bind new object names to the issuing account and portal without changing device requests.
export function signedUploadKey(key:string,user:number,tenant:number,secret=process.env.PAYLOAD_SECRET){
  if(!secret||!Number.isSafeInteger(user)||!Number.isSafeInteger(tenant)||tenant<1||user<1)return key
  const tag=createHmac('sha256',secret).update(JSON.stringify(['media-v1',user,tenant,key])).digest('hex').slice(0,32)
  return key.replace(/(\.[a-z0-9]+)$/i,'-aos1-'+tag+'$1')
}

export function uploadOwner(key:string,user:number,tenant:number,secret=process.env.PAYLOAD_SECRET){
  const original=key.replace(/-aos1-[a-f0-9]{32}(\.[a-z0-9]+)$/i,'$1')
  if(original===key)return undefined
  return signedUploadKey(original,user,tenant,secret)===key?user:null
}
