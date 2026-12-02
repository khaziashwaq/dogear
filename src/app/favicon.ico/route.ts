/** Browsers and crawlers still ask for /favicon.ico directly; the icon itself is app/icon.svg. */
export function GET(request: Request) {
  return Response.redirect(new URL("/icon.svg", request.url), 308);
}
