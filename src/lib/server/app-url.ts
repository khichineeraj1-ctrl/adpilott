/**
 * An absolute URL on the address people use. Behind Firebase Hosting the request
 * reaches Cloud Run addressed to its own run.app host, so redirects are built from
 * APP_URL rather than from the incoming request.
 */
export const appUrl = (path: string, request: Request) => new URL(path, process.env.APP_URL ?? request.url);
