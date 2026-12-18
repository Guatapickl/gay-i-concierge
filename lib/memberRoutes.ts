// Keep the layout's initial render in sync with the sign-in redirect.
const memberRoutes = ['/hub', '/show-and-tell', '/profile', '/events', '/resources', '/robot', '/community', '/calendar', '/dates'];

export function isMemberRoute(pathname: string) {
  return memberRoutes.some(route => pathname === route || pathname.startsWith(route + '/'));
}
