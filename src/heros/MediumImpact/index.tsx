import { coverFocus } from '../postCover'
import React from 'react'

import type { Page } from '@/payload-types'

import { CMSLink } from '@/components/Link'
import { Media } from '@/components/Media'
import { RichText } from '@/components/RichText'

export const MediumImpactHero: React.FC<Page['hero'] & { postCover?: boolean }> = ({ postCover, links, media, richText }) => {
  return (
    <div className="">
      <div className="container mb-8">
        {richText && <RichText className="mb-6" data={richText} enableGutter={false} />}

        {Array.isArray(links) && links.length > 0 && (
          <ul className="flex gap-4">
            {links.map(({ link }, i) => {
              return (
                <li key={i}>
                  <CMSLink {...link} />
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <div className={postCover ? undefined : "container"} data-post-cover={postCover || undefined}>
        {media && typeof media === 'object' && (
          <div className={postCover ? undefined : "max-h-[60vh] overflow-hidden rounded-lg"}>
            <Media
              className={postCover ? undefined : "-mx-4 md:-mx-8 2xl:-mx-16"}
              imgClassName={postCover ? 'block w-full h-auto max-h-[68svh] object-cover' : 'w-full h-auto object-cover'}
              objectPosition={postCover ? coverFocus(media) : undefined}
              priority
              resource={media}
              size="100vw"
            />
            {media?.caption && (
              <div className={postCover ? "container mt-3 text-sm text-muted-foreground" : "mt-3"}>
                <RichText data={media.caption} enableGutter={false} />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
