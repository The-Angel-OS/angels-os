import {expect,it,vi,afterEach} from 'vitest'
const {send,put}=vi.hoisted(()=>({send:vi.fn(),put:vi.fn()}))
vi.mock('@aws-sdk/client-s3',()=>({
 S3Client:class{send=send;destroy(){}},
 PutObjectCommand:class{constructor(public input:unknown){}},
 ListObjectsV2Command:class{}
}))
vi.mock('@vercel/blob',()=>({put}))
import {casPutBuffer} from '@/utilities/worksCas'
afterEach(()=>{vi.unstubAllEnvs();vi.clearAllMocks()})
it('uses immutable R2 objects even when the legacy token exists',async()=>{
 for(const key of ['BUCKET','ENDPOINT','ACCESS_KEY_ID','SECRET_ACCESS_KEY','PUBLIC_URL'])vi.stubEnv('R2_'+key,'https://example.com/')
 vi.stubEnv('BLOB_READ_WRITE_TOKEN','fixture')
 const result=await casPutBuffer(Buffer.from('sample'),'jpg')
 expect(result.url).toBe('https://example.com/library/cas/'+result.cid+'.jpg')
 expect(send.mock.calls[0][0].input).toMatchObject({IfNoneMatch:'*',ContentType:'image/jpeg'})
 send.mockRejectedValueOnce({$metadata:{httpStatusCode:412}})
 expect(await casPutBuffer(Buffer.from('sample'),'jpg')).toEqual(result)
 send.mockRejectedValueOnce(Error('unavailable'))
 await expect(casPutBuffer(Buffer.from('sample'),'jpg')).rejects.toThrow('unavailable')
 await expect(casPutBuffer(Buffer.from('sample'),'../png')).rejects.toThrow()
 expect(put).not.toHaveBeenCalled()
})
