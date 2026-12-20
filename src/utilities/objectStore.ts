import {S3Client,ListObjectsV2Command,PutObjectCommand} from '@aws-sdk/client-s3'

export const hasObjectStore=()=>Boolean(process.env.R2_BUCKET&&process.env.R2_ENDPOINT&&process.env.R2_ACCESS_KEY_ID&&process.env.R2_SECRET_ACCESS_KEY&&process.env.R2_PUBLIC_URL)
function client(){
 if(!hasObjectStore())throw Error('R2 configuration incomplete')
 return new S3Client({region:'auto',endpoint:process.env.R2_ENDPOINT,forcePathStyle:true,
   credentials:{accessKeyId:process.env.R2_ACCESS_KEY_ID!,secretAccessKey:process.env.R2_SECRET_ACCESS_KEY!}})
}

export async function probeObjectStore(){
 const s3=client()
 try{await s3.send(new ListObjectsV2Command({Bucket:process.env.R2_BUCKET,MaxKeys:1}),{abortSignal:AbortSignal.timeout(5000)})}
 finally{s3.destroy()}
}

export async function putAsset(key:string,body:Buffer){
 if(!/^library\/cas\/[a-f0-9]{64}\.[a-z0-9]{1,12}$/.test(key))throw Error('Invalid Works key')
 const types:Record<string,string>={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',avif:'image/avif',mp4:'video/mp4',mp3:'audio/mpeg',pdf:'application/pdf'}
 const ContentType=types[key.split('.').pop()!]||'application/octet-stream'
 const s3=client()
 try{
   await s3.send(new PutObjectCommand({Bucket:process.env.R2_BUCKET,Key:key,Body:body,ContentType,IfNoneMatch:'*'}))
 }catch(error){
   if((error as {$metadata?:{httpStatusCode?:number}})?.$metadata?.httpStatusCode!==412)throw error
 }finally{s3.destroy()}
 return process.env.R2_PUBLIC_URL!.replace(/\/+$/,'')+'/'+key
}
