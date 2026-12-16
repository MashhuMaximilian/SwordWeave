import { currentUsage } from "@/lib/operations/route-usage";
import { NextResponse, type NextRequest, type NextFetchEvent } from "next/server";
import { isPublicPage, PUBLIC_PAGES, PUBLIC_MARKDOWN_ASSETS, markdownPath, PUBLIC_MARKDOWN_MEDIA_TYPE } from "@/lib/seo/public-pages";
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { isGuestAtelierPath } from "@/lib/sandbox/atelier-public-catalog";

// Routes that require authentication
const isProtectedRoute = createRouteMatcher([
  "/atelier(.*)",
  "/sandbox(.*)",
  "/characters(.*)",
  "/settings(.*)",
  "/builds(.*)",
  "/items(.*)",
  "/monsters/new(.*)",
  "/monsters/play(.*)",
]);

// Routes that are explicitly public
const isPublicRoute = createRouteMatcher([
  "/",
  "/u/(.*)",
  "/library(.*)",
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/api/webhooks/(.*)",
  "/api/users/check-username",
]);

const authenticatedProxy = clerkMiddleware(async (auth, req) => {
  // Observe first. Enforcement is an independent operator decision.
  if (process.env["SW_READ_LIMIT"] === "enforce" && currentUsage()?.over && req.method === "GET" && !(await auth()).userId) {
    return NextResponse.json({ error: "Please retry shortly." }, {
      status: 429, headers: { "Retry-After": "60", "Cache-Control": "private, no-store" },
    });
  }
  if (req.nextUrl.pathname.endsWith('.md')) {
    if (PUBLIC_MARKDOWN_ASSETS.has(req.nextUrl.pathname)) {
      const response = NextResponse.next();
      response.headers.set('Content-Type', `${PUBLIC_MARKDOWN_MEDIA_TYPE}; charset=utf-8`);
      response.headers.set('X-Robots-Tag', 'noindex, follow');
      return response;
    }
    if (!Object.keys(PUBLIC_PAGES).some(path => markdownPath(path) === req.nextUrl.pathname)) {
      return new NextResponse('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex' } });
    }
    const destination = req.nextUrl.clone();
    destination.pathname = `/api/discovery${req.nextUrl.pathname}`;
    destination.search = '';
    return NextResponse.rewrite(destination);
  }
  const isSheet = /^\/characters\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\/?$/i.test(req.nextUrl.pathname);
  const isCompanionReview = (process.env["MCP_PRIVATE_TEST_ENABLED"] === "true" ||
    (process.env["MCP_FIXTURE_ENABLED"] === "true" && process.env["MCP_STAGING_REVIEW_ENABLED"] === "true")) && /^\/companion\/review\/[^/]+\/?$/.test(req.nextUrl.pathname);
  // The sheet server page checks publication/share access. Editing routes stay protected.
  if (isCompanionReview || (isProtectedRoute(req) && !isSheet && !isGuestAtelierPath(req.nextUrl.pathname))) {
    await auth.protect();
  }
  const response = NextResponse.next();
  if (process.env["VERCEL_ENV"] === "preview" || process.env["SW_DEPLOYMENT_MODE"] === "preview" || process.env["SW_DEPLOYMENT_MODE"] === "restore" || !isPublicPage(req.nextUrl.pathname) || Array.from(req.nextUrl.searchParams.keys()).some(key => !["utm_source", "utm_medium", "utm_campaign", "utm_content"].includes(key))) {
    response.headers.set("X-Robots-Tag", "noindex, follow");
  }
  return response;
});

export default function proxy(req: NextRequest, event: NextFetchEvent) {
  const path = req.nextUrl.pathname;
  // The MCP route verifies its OAuth bearer token. Public discovery, domain
  // verification, and health checks do not require a Clerk website session.
  if (path === "/api/health/live" || path === "/api/health/ready" || path === "/api/mcp" || path === "/api/mcp/private-test" ||
      path === "/.well-known/oauth-protected-resource/api/mcp" ||
      path === "/.well-known/oauth-protected-resource/api/mcp/private-test" || path === "/.well-known/openai-apps-challenge") {
    return NextResponse.next();
  }
  return authenticatedProxy(req, event);
}

export const config = {
  matcher: [
    // Skip Next.js internals and all static files
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
  ],
};
