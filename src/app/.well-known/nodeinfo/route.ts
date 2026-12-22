import { NextResponse } from 'next/server'
import { getBaseUrl } from '@/lib/federation'

// NodeInfo discovery: GET /.well-known/nodeinfo -> schema 2.1 document.
export async function GET() {
  return NextResponse.json(
    {
      links: [
        {
          rel: 'http://nodeinfo.diaspora.software/ns/schema/2.1',
          href: `${getBaseUrl()}/api/fediverse/nodeinfo/2.1`,
        },
      ],
    },
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      },
    },
  )
}
