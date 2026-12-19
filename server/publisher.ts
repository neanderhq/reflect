import { createRequire } from "node:module";
import { isAbsolute } from "node:path";
import { nativeProvider } from "./native-auth";
import { AppError } from "./model";

const requireRuntime = createRequire("/run/secrets/package.json");

type Fixture = { claim(email: string, password: string, code: string): Promise<string> };
let fixture: Fixture | undefined;
export function setTestPublisher(value: Fixture) {
  if (process.env.NODE_ENV === "production") throw new Error("Test publisher cannot serve the production app");
  fixture = value;
}

function unavailable() {
  return new AppError("MANAGED_SIGN_IN_UNAVAILABLE", 503);
}

export async function firstPublisherEmail() {
  const address = process.env.NEANDER_AUTH_FIRST_PUBLISHER_URL;
  const mode = process.env.NEANDER_AUTH_CREDENTIAL_MODE;
  if (address === undefined && mode === undefined) {
    const helper = process.env.NEANDER_PREVIEW_ACCOUNT_LINK_HELPER;
    if (!helper || !isAbsolute(helper)) throw new AppError("PUBLISH_FIRST", 503);
    let owner: unknown;
    try {
      const { requestPreviewOwner } = requireRuntime(helper) as {
        requestPreviewOwner: () => Promise<string | null>;
      };
      owner = await requestPreviewOwner();
    } catch { throw unavailable(); }
    if (owner === null) throw new AppError("PUBLISHER_VERIFICATION_REQUIRED", 409);
    if (typeof owner !== "string" || !owner.trim()) throw unavailable();
    return owner;
  }

  const url = URL.parse(address ?? "");
  if (!url || url.pathname !== "/cloud/auth/first-publisher" ||
      url.href !== url.origin + url.pathname) throw unavailable();
  const local = mode === undefined && url.protocol === "http:"
    && ["127.0.0.1", "host.docker.internal"].includes(url.hostname)
    && process.env.NEANDER_AUTH_PROJECT_ID?.startsWith("demo-reflect-")
    && /^(127\.0\.0\.1|host\.docker\.internal):\d+$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "");
  let response: Response;
  try {
    if (local) {
      response = await fetch(url, { method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000) });
    } else {
      const runtime = URL.parse(process.env.NEANDER_PUBLISHED_RUNTIME_URL ?? "");
      if (mode !== "app-pass" || url.protocol !== "https:" || runtime?.href !== `${url.origin}/`) throw unavailable();
      const { requestFirstPublisher } = requireRuntime("./publisher.cjs") as {
        requestFirstPublisher: () => Promise<Response>;
      };
      response = await requestFirstPublisher();
    }
  } catch { throw unavailable(); }
  if (response?.status === 409) throw new AppError("PUBLISHER_VERIFICATION_REQUIRED", 409);
  if (!response?.ok) throw unavailable();
  const body = await response.json().catch(() => null);
  if (typeof body?.email !== "string" || !body.email.trim()) throw unavailable();
  return body.email as string;
}

async function providerRequest(action: string, body: Record<string, unknown>) {
  const response = await nativeProvider().request(action, body).catch(() => { throw unavailable(); });
  if (response.status >= 500) throw unavailable();
  return response;
}

export async function sendPublisherLink(email: string, origin: string) {
  if (email !== await firstPublisherEmail()) return;
  const sent = await providerRequest("sendOobCode", {
    email, requestType: "EMAIL_SIGNIN", continueUrl: new URL("/login", origin).href, canHandleCodeInApp: true,
  });
  if (!sent.ok) throw unavailable();
}

export async function enrollPublisher(email: string, password: string, code: string) {
  if (fixture) return fixture.claim(email, password, code);
  const usePublisherEmail = () => new AppError("SETUP_NOT_AUTHORIZED", 403);
  if (email !== await firstPublisherEmail()) throw usePublisherEmail();
  const signedIn = await providerRequest("signInWithEmailLink", { email, oobCode: code });
  if (!signedIn.ok) throw new AppError("PUBLISHER_LINK_INVALID", 401);
  const body = await signedIn.json().catch(() => null);
  if (typeof body?.idToken !== "string") throw unavailable();
  const { auth, tenantId } = nativeProvider();
  const token = await auth.verifyIdToken(body.idToken, true).catch(() => { throw unavailable(); });
  if (token.email?.toLowerCase() !== email || !token.email_verified || token.firebase.tenant !== tenantId) {
    throw usePublisherEmail();
  }
  const updated = await providerRequest("update", { idToken: body.idToken, password, returnSecureToken: true });
  if (!updated.ok) throw new AppError("PUBLISHER_LINK_INVALID", 401);
  return token.uid;
}
