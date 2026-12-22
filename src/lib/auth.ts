import { NextAuthOptions } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import GoogleProvider from 'next-auth/providers/google'
import GitHubProvider from 'next-auth/providers/github'
import DiscordProvider from 'next-auth/providers/discord'
import TwitterProvider from 'next-auth/providers/twitter'
import FacebookProvider from 'next-auth/providers/facebook'
import { prisma } from './prisma'
import bcrypt from 'bcryptjs'
import { randomBytes } from 'crypto'
import { sendVerificationEmail } from './email'
import { findFounderUser } from './founder'
import { findUserByEmail, normalizeEmail } from './emailLookup'

if (!process.env.NEXTAUTH_SECRET) {
  throw new Error('NEXTAUTH_SECRET environment variable is not set')
}

// Per-email failed-login throttle (defense in depth behind the middleware
// per-IP bucket). 5 failures within 15 minutes locks that email for 15
// minutes. In-memory per instance — imperfect on serverless, but combined
// with the IP bucket it stops single-account credential stuffing without
// locking out shared-IP households.
const LOGIN_MAX_FAILURES = 5
const LOGIN_WINDOW_MS = 15 * 60 * 1000
const LOGIN_LOCK_MS = 15 * 60 * 1000
interface LoginFailEntry { count: number; firstAt: number; lockedUntil: number }
declare global { var loginFailureStore: Map<string, LoginFailEntry> | undefined }
if (!global.loginFailureStore) global.loginFailureStore = new Map()
const loginFailures = global.loginFailureStore

function isLoginLocked(key: string): boolean {
  const entry = loginFailures.get(key)
  if (!entry) return false
  if (entry.lockedUntil > Date.now()) return true
  if (Date.now() - entry.firstAt > LOGIN_WINDOW_MS) loginFailures.delete(key)
  return false
}
function recordLoginFailure(key: string): void {
  const now = Date.now()
  const entry = loginFailures.get(key)
  if (!entry || now - entry.firstAt > LOGIN_WINDOW_MS) {
    loginFailures.set(key, { count: 1, firstAt: now, lockedUntil: 0 })
    return
  }
  entry.count++
  if (entry.count >= LOGIN_MAX_FAILURES) entry.lockedUntil = now + LOGIN_LOCK_MS
}
function recordLoginSuccess(key: string): void {
  loginFailures.delete(key)
}

function oauthEnv(name: string): string | undefined {
  const v = (process.env[name] || '').trim()
  return v ? v : undefined
}

const googleId = oauthEnv('GOOGLE_CLIENT_ID')
const googleSecret = oauthEnv('GOOGLE_CLIENT_SECRET')
const githubId = oauthEnv('GITHUB_CLIENT_ID')
const githubSecret = oauthEnv('GITHUB_CLIENT_SECRET')
const discordId = oauthEnv('DISCORD_CLIENT_ID')
const discordSecret = oauthEnv('DISCORD_CLIENT_SECRET')
const twitterId = oauthEnv('TWITTER_CLIENT_ID')
const twitterSecret = oauthEnv('TWITTER_CLIENT_SECRET')
const facebookId = oauthEnv('FACEBOOK_CLIENT_ID')
const facebookSecret = oauthEnv('FACEBOOK_CLIENT_SECRET')

export const authOptions: NextAuthOptions = {
  providers: [
    // Only register OAuth providers with real credentials. Registering with
    // empty strings renders dead buttons that fail at the provider.
    ...(googleId && googleSecret
      ? [GoogleProvider({ clientId: googleId, clientSecret: googleSecret })]
      : []),
    ...(githubId && githubSecret
      ? [GitHubProvider({ clientId: githubId, clientSecret: githubSecret })]
      : []),
    ...(discordId && discordSecret
      ? [DiscordProvider({ clientId: discordId, clientSecret: discordSecret })]
      : []),
    ...(twitterId && twitterSecret
      ? [TwitterProvider({ clientId: twitterId, clientSecret: twitterSecret })]
      : []),
    ...(facebookId && facebookSecret
      ? [FacebookProvider({ clientId: facebookId, clientSecret: facebookSecret })]
      : []),
    CredentialsProvider({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
        rememberMe: { label: 'Remember Me', type: 'boolean' }
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null
        }

        const loginKey = normalizeEmail(credentials.email)
        if (isLoginLocked(loginKey)) {
          return null
        }

        const user = await findUserByEmail(credentials.email)

        if (!user) {
          recordLoginFailure(loginKey)
          return null
        }

        if (!user.password) {
          recordLoginFailure(loginKey)
          return null
        }

        const isPasswordValid = await bcrypt.compare(
          credentials.password,
          user.password
        )
        if (!isPasswordValid) {
          recordLoginFailure(loginKey)
          return null
        }
        recordLoginSuccess(loginKey)

        const adminEmails = (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean)
        const adminNames = (process.env.ADMIN_NAMES || '').split(',').map(n => n.trim().toLowerCase()).filter(Boolean)
        const isAdminEmail = adminEmails.includes(user.email.toLowerCase())
        const isAdminName = user.name ? adminNames.includes(user.name.toLowerCase()) : false

        if ((isAdminEmail || isAdminName) && user.role === 'USER') {
          await prisma.user.update({
            where: { id: user.id },
            data: { role: 'ADMIN' }
          })
          user.role = 'ADMIN'
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
          username: user.username,
          role: user.role as string,
          rememberMe: credentials.rememberMe === 'true'
        }
      }
    })
  ],
  session: {
    strategy: 'jwt',
    maxAge: 30 * 24 * 60 * 60, // 30 days default
  },
  pages: {
    signIn: '/auth/login',
    error: '/auth/login'
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === 'credentials') return true

      // OAuth sign-in: find or create user by email
      if (account && user.email) {
        const existingUser = await findUserByEmail(user.email)

        if (existingUser) {
          if (existingUser.password) {
            return '/auth/login?error=OAuthAccountNotLinked'
          }
          // Link OAuth provider to existing OAuth-only user
          const existingLink = await prisma.oAuthProvider.findFirst({
            where: {
              userId: existingUser.id,
              provider: account.provider,
            }
          })
          if (!existingLink) {
            await prisma.oAuthProvider.create({
              data: {
                userId: existingUser.id,
                provider: account.provider,
                providerAccountId: account.providerAccountId,
                profile: profile ? JSON.stringify(profile) : null,
              }
            })
            // Update user image from OAuth provider if not set
            if (!existingUser.image && user.image) {
              await prisma.user.update({
                where: { id: existingUser.id },
                data: { image: user.image }
              })
            }
          }
          return true
        }

        // Create new user from OAuth profile
        const name = user.name || profile?.name || account.provider.split('-')[0]
        const baseUsername = (name as string)?.toLowerCase().replace(/[^a-z0-9]/g, '') || `user_${Date.now()}`
        let username = baseUsername
        let counter = 1
        while (await prisma.user.findUnique({ where: { username } })) {
          username = `${baseUsername}${counter}`
          counter++
        }

        const newUser = await prisma.user.create({
          data: {
            email: normalizeEmail(user.email),
            name: name as string,
            username,
            password: '', // OAuth users have no password
            image: user.image || null,
          }
        })

        // Send verification email for OAuth signups
        const verifyToken = randomBytes(32).toString('hex')
        try {
          await prisma.verificationToken.create({
            data: { token: verifyToken, userId: newUser.id, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) }
          })
          await sendVerificationEmail(newUser.email, verifyToken)
        } catch {
          console.error('Failed to create verification token or send email')
        }

        // Auto-connect with founder
        const founder = await findFounderUser()
        if (founder && founder.id !== newUser.id) {
          await prisma.connection.create({
            data: {
              requesterId: newUser.id,
              receiverId: founder.id,
              status: 'ACCEPTED'
            }
          }).catch((err: Error) => console.error('Failed to create auto-connection:', err))
        }

        // Link OAuth provider
        await prisma.oAuthProvider.create({
          data: {
            userId: newUser.id,
            provider: account.provider,
            providerAccountId: account.providerAccountId,
            profile: profile ? JSON.stringify(profile) : null,
          }
        })

        // Subscribe to newsletter
        await prisma.emailSubscriber.upsert({
          where: { email: normalizeEmail(user.email) },
          update: {},
          create: { email: normalizeEmail(user.email), name: name as string, source: 'oauth_registration' }
        }).catch((err: Error) => console.error('Failed to subscribe OAuth user:', err))

        return true
      }

      return false
    },
    async jwt({ token, user, account: _account }) {
      if (user) {
        token.id = user.id
        token.email = user.email
        token.name = user.name
        token.username = (user as { username?: string }).username
        token.role = (user as { role?: string }).role || 'USER'
        token.picture = (user as { image?: string | null }).image || null
        if ('rememberMe' in user) {
          token.rememberMe = (user as { rememberMe?: boolean }).rememberMe
        }
      }

      const userId = (token.id as string) || (token.sub as string)
      if (userId) {
        try {
          const dbUser = await prisma.user.findUnique({
            where: { id: userId },
            select: { role: true, username: true, image: true, name: true }
          })
          if (dbUser) {
            token.role = dbUser.role
            token.username = dbUser.username
            token.name = dbUser.name
            if (dbUser.image) {
              token.picture = dbUser.image
            }
          }
        } catch (e) {
          console.error('JWT DB refresh failed:', e)
        }
      }

      return token
    },
    async session({ session, token }) {
      if (session.user) {
        const userId = (token.id as string) || (token.sub as string)
        ;(session.user as Record<string, unknown>).id = userId
        ;(session.user as Record<string, unknown>).email = token.email as string
        ;(session.user as Record<string, unknown>).role = (token.role as string) || 'USER'
        ;(session.user as Record<string, unknown>).username = token.username as string | undefined
        ;(session.user as Record<string, unknown>).name = token.name as string | null
        ;(session.user as Record<string, unknown>).image = (token.picture as string) || null
      }
      return session
    }
  }
}