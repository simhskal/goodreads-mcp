import {
  metadataCorsOptionsRequestHandler,
  protectedResourceHandler,
} from "mcp-handler";
import { isSharedPublicDeployment } from "../packages/server-local/src/hosted.js";
import {
  authIssuer,
  legacyMcpResource,
} from "../packages/server-vercel/src/config.js";

export function GET(request: Request): Response {
  if (!isSharedPublicDeployment()) {
    return new Response(null, {
      status: 404,
      headers: { "cache-control": "no-store" },
    });
  }
  return protectedResourceHandler({
    authServerUrls: [authIssuer()],
    resourceUrl: legacyMcpResource(),
  })(request);
}

export const OPTIONS = metadataCorsOptionsRequestHandler();
