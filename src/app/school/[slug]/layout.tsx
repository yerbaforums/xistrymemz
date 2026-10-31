import type { Metadata } from 'next'
import { prisma } from '@/lib/prisma'
import styles from '@/app/dashboard/layout.module.css'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const school = await prisma.user.findFirst({
    where: { schoolSlug: slug },
    select: { schoolName: true, schoolAbout: true, schoolImage: true, name: true },
  })
  if (!school) return {}
  const name = school.schoolName || school.name || slug
  const title = `${name} — School — XistrYmemZ`
  const description =
    school.schoolAbout?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) ||
    `${name} teaches and shares on XistrYmemZ`
  return {
    title,
    description,
    openGraph: { title, description, images: school.schoolImage ? [school.schoolImage] : [] },
    twitter: { card: 'summary_large_image', title, description },
  }
}

export default async function SchoolLayout({
  children,
}: {
  children: React.ReactNode
}) {

  return (
    <div className={styles.layout}>
      <div className={styles.container}>
        <main className={styles.main}>
          {children}
        </main>
      </div>
    </div>
  )
}
