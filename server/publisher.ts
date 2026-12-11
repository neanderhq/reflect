import { GoogleAuth } from "google-auth-library";
import { nativeProvider } from "./native-auth";
import { AppError } from "./model";

const google = new GoogleAuth();

type Fixture = { claim(email: string, password: string, code: string): Promise<string> };
let fixture: Fixture | undefined;
export function setTestPublisher(value: Fixture) {
  if (process.env.NODE_ENV === "production") throw new Error("Test publisher cannot serve the production app");
  fixture = value;
}

function unavailable() {
  return new AppError("MANAGED_SIGN_IN_UNAVAILABLE", 503);
}

async function firstPublisherEmail() {
  const address = process.env.NEANDER_AUTH_FIRST_PUBLISHER_URL;
  if (!address) throw new AppError("PUBLISH_FIRST", 503);
  const url = URL.parse(address);
  const { emulator, projectId } = nativeProvider();
  const local = url?.protocol === "http:" && ["127.0.0.1", "host.docker.internal"].includes(url.hostname)
    && projectId.startsWith("demo-reflect-") && /^(127\.0\.0\.1|host\.docker\.internal):\d+$/.test(emulator ?? "");
  if (!url || (!local && url.protocol !== "https:") || url.pathname !== "/cloud/auth/first-publisher" ||
      url.username || url.password || url.search || url.hash) throw unavailable();
  let response: Response;
  try {
    const token = local ? undefined : await (await google.getIdTokenClient(url.href)).idTokenProvider.fetchIdToken(url.href);
    response = await fetch(url, { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : undefined,
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000) });
  } catch { throw unavailable(); }
  if (response.status === 409) throw new AppError("PUBLISHER_VERIFICATION_REQUIRED", 409);
  if (!response.ok) throw unavailable();
  const body = await response.json().catch(() => null);
  if (typeof body?.email !== "string") throw unavailable();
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
