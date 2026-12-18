import { NextResponse, type NextRequest } from 'next/server'
import { publicRequestUrl } from './lib/publicRequestUrl'
import { isMemberRoute } from './lib/memberRoutes'

/**
 * Edge middleware. The Firebase Admin SDK can't run here, so we only check
 * that the `__session` cookie exists for protected routes; server components
 * and API routes verify it for real (see lib/firebase/session.ts).
 */
const SESSION_COOKIE = '__session'

export function middleware(request: NextRequest) {
    const publicUrl = publicRequestUrl(request)
    const hostname = publicUrl.hostname
    if (hostname === 'www.gayiclub.com') {
        publicUrl.hostname = 'gayiclub.com'
        return NextResponse.redirect(publicUrl, 308)
    }
    const hasSession = !!request.cookies.get(SESSION_COOKIE)?.value

    if (!hasSession && isMemberRoute(request.nextUrl.pathname)) {
        // Redirect to login if accessing a protected route without a session,
        // remembering the page (and query, e.g. an RSVP answer) to return to.
        const url = new URL(publicUrl)
        url.pathname = '/auth/sign-in'
        url.search = ''
        url.searchParams.set('next', `${request.nextUrl.pathname}${request.nextUrl.search}`)
        return NextResponse.redirect(url)
    }

    const response = NextResponse.next()
    if (hostname !== 'gayiclub.com' && hostname !== 'www.gayiclub.com') {
        response.headers.set('X-Robots-Tag', 'noindex, nofollow')
    }
    return response
}

export const config = {
    matcher: [
        /*
         * Match all request paths except for the ones starting with:
         * - _next/static (static files)
         * - _next/image (image optimization files)
         * - favicon.ico (favicon file)
         * Feel free to modify this pattern to include more paths.
         */
        '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
    ],
}
