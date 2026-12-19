import assert from "node:assert/strict";
import Module from "node:module";
import { test, type TestContext } from "node:test";
import { nativeProvider } from "../server/native-auth";
import { enrollPublisher, firstPublisherEmail } from "../server/publisher";
import { requestFirstPublisher as requestFixturePublisher } from "./fixtures/publisher.cjs";

const runtimeOrigin = "https://runtime.example.test";
const publisherUrl = runtimeOrigin + "/cloud/auth/first-publisher";
const owner = "owner@example.test";
const unavailable = { code: "MANAGED_SIGN_IN_UNAVAILABLE", status: 503 };
const verificationRequired = { code: "PUBLISHER_VERIFICATION_REQUIRED", status: 409 };

function fixture(t: TestContext) {
  const previous = process.env;
  process.env = {
    ...previous,
    NEANDER_AUTH_CREDENTIAL_MODE: "app-pass",
    NEANDER_AUTH_FIRST_PUBLISHER_URL: publisherUrl,
    NEANDER_PUBLISHED_RUNTIME_URL: runtimeOrigin,
    NEANDER_AUTH_PROJECT_ID: "demo-reflect-publisher",
    NEANDER_AUTH_TENANT_ID: "fictional-tenant",
    NEANDER_AUTH_API_KEY: "fictional-api-key",
    FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
    NEANDER_PREVIEW_ACCOUNT_LINK_HELPER: "/fixture/account-link.cjs",
  };
  t.after(() => { process.env = previous; });

  const requestFirstPublisher = t.mock.fn(async () => Response.json({ email: owner }));
  const requestPreviewOwner = t.mock.fn<() => Promise<string | null>>(async () => owner);
  const originalRequire = Module.prototype.require;
  const load = t.mock.method(Module.prototype, "require", function (this: NodeJS.Module, name: string) {
    if (this.filename === "/run/secrets/package.json") {
      if (name === "./publisher.cjs") return { requestFirstPublisher };
      if (name === "/fixture/account-link.cjs") return { requestPreviewOwner };
    }
    return originalRequire.call(this, name);
  });
  const fetch = t.mock.method(globalThis, "fetch", async (): Promise<Response> => {
    assert.fail("Publisher lookup must use the mounted helper");
  });
  return { requestFirstPublisher, requestPreviewOwner, load, fetch };
}

test("published first-publisher lookup uses the HTTPS runtime adapter", async t => {
  const { requestFirstPublisher, requestPreviewOwner, fetch } = fixture(t);
  assert.equal(await firstPublisherEmail(), owner);
  assert.equal(requestFirstPublisher.mock.callCount(), 1);
  assert.equal(requestPreviewOwner.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test("the production smoke-test adapter returns its fictional publisher without a request", async t => {
  const { requestFirstPublisher, fetch } = fixture(t);
  requestFirstPublisher.mock.mockImplementation(requestFixturePublisher);
  assert.equal(await firstPublisherEmail(), "hannah@pine.test");
  assert.equal(fetch.mock.callCount(), 0);
});

test("invalid published modes and endpoints fail before requesting an identity", async t => {
  const { requestFirstPublisher, requestPreviewOwner, fetch } = fixture(t);
  delete process.env.NEANDER_AUTH_CREDENTIAL_MODE;
  await assert.rejects(firstPublisherEmail, unavailable);
  process.env.NEANDER_AUTH_CREDENTIAL_MODE = "google-id-token";
  await assert.rejects(firstPublisherEmail, unavailable);
  process.env.NEANDER_AUTH_CREDENTIAL_MODE = "app-pass";
  for (const address of [
    "https://other.example.test/cloud/auth/first-publisher",
    runtimeOrigin + "/cloud/auth/account-link",
    publisherUrl + "?",
    "http://127.0.0.1:8099/cloud/auth/first-publisher",
  ]) {
    process.env.NEANDER_AUTH_FIRST_PUBLISHER_URL = address;
    await assert.rejects(firstPublisherEmail, unavailable);
  }
  process.env.NEANDER_AUTH_FIRST_PUBLISHER_URL = publisherUrl;
  process.env.NEANDER_PUBLISHED_RUNTIME_URL = runtimeOrigin + "/wrong";
  await assert.rejects(firstPublisherEmail, unavailable);
  assert.equal(requestFirstPublisher.mock.callCount(), 0);
  assert.equal(requestPreviewOwner.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test("unavailable and invalid adapter results fail closed", async t => {
  const { requestFirstPublisher, requestPreviewOwner, load, fetch } = fixture(t);
  for (const response of [new Response("invalid"), Response.json({ email: "" }), new Response(null, { status: 503 })]) {
    requestFirstPublisher.mock.mockImplementation(async () => response);
    await assert.rejects(firstPublisherEmail, unavailable);
  }
  requestFirstPublisher.mock.mockImplementation(async () => new Response(null, { status: 409 }));
  await assert.rejects(firstPublisherEmail, verificationRequired);
  load.mock.mockImplementation(() => { throw new Error("fixture adapter unavailable"); });
  await assert.rejects(firstPublisherEmail, unavailable);
  assert.equal(requestPreviewOwner.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test("Preview lookup requires a confirmed owner", async t => {
  const { requestFirstPublisher, requestPreviewOwner, fetch } = fixture(t);
  delete process.env.NEANDER_AUTH_FIRST_PUBLISHER_URL;
  await assert.rejects(firstPublisherEmail, unavailable);
  assert.equal(requestPreviewOwner.mock.callCount(), 0);
  delete process.env.NEANDER_AUTH_CREDENTIAL_MODE;
  process.env.NEANDER_PREVIEW_ACCOUNT_LINK_HELPER = "relative.cjs";
  await assert.rejects(firstPublisherEmail, { code: "PUBLISH_FIRST", status: 503 });
  process.env.NEANDER_PREVIEW_ACCOUNT_LINK_HELPER = "/fixture/account-link.cjs";
  assert.equal(await firstPublisherEmail(), owner);
  requestPreviewOwner.mock.mockImplementation(async () => null);
  await assert.rejects(enrollPublisher(owner, "fictional-password", "fictional-code"), verificationRequired);
  delete process.env.NEANDER_PREVIEW_ACCOUNT_LINK_HELPER;
  await assert.rejects(firstPublisherEmail, { code: "PUBLISH_FIRST", status: 503 });
  assert.equal(requestFirstPublisher.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test("a verified publisher lookup still requires a verified identity from the configured tenant", async t => {
  const { fetch } = fixture(t);
  fetch.mock.mockImplementation(async () => Response.json({ idToken: "fictional-id-token" }));
  const { auth, tenantId } = nativeProvider();
  const verify = t.mock.method(Object.getPrototypeOf(auth), "verifyIdToken", async () => ({
    uid: "fictional-user", email: owner, email_verified: false, firebase: { tenant: tenantId },
  }));
  const forbidden = { code: "SETUP_NOT_AUTHORIZED", status: 403 };
  await assert.rejects(enrollPublisher("other@example.test", "fictional-password", "fictional-code"), forbidden);
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(enrollPublisher(owner, "fictional-password", "fictional-code"), forbidden);
  verify.mock.mockImplementation(async () => ({
    uid: "fictional-user", email: owner, email_verified: true, firebase: { tenant: "wrong-tenant" },
  }));
  await assert.rejects(enrollPublisher(owner, "fictional-password", "fictional-code"), forbidden);
  assert.equal(verify.mock.callCount(), 2);
  assert.equal(fetch.mock.callCount(), 2, "Neither rejected identity can update a password");
});
