import { afterAll, expect, test } from "bun:test";
import { generateSigningKey, ed25519Signer } from "./signer.ts";
import { Uplink } from "./uplink.ts";
import type { RelayCohort } from "./wire/index.ts";

let dialed = Promise.withResolvers<URL>();
const relay = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: (request, server) => {
    dialed.resolve(new URL(request.url));
    return server.upgrade(request) ? undefined : new Response("upgrade", { status: 426 });
  },
  websocket: { message: () => undefined },
});
afterAll(() => relay.stop(true));

async function dial(cohort: RelayCohort | undefined, credit?: boolean): Promise<URL> {
  dialed = Promise.withResolvers();
  const uplink = await Uplink.start({
    relayUrl: `http://127.0.0.1:${relay.port}`,
    signer: ed25519Signer(generateSigningKey()),
    onSession: () => undefined,
    cohort,
    ...(credit === undefined ? {} : { credit }),
  });
  try {
    return await dialed.promise;
  } finally {
    uplink.stop();
  }
}

test.each(["test", "internal"] as const)(
  "an uplink with cohort %p dials ?traffic=%s beside its credit opt-in",
  async (cohort) => {
    const url = await dial(cohort);
    expect(url.searchParams.get("traffic")).toBe(cohort);
    expect(url.searchParams.get("credit")).toBe("1");
  },
);

test("an uplink without a cohort dials exactly as before: no cohort query", async () => {
  const url = await dial(undefined);
  expect(url.search).toBe("?credit=1");
  expect((await dial(undefined, false)).search).toBe("");
});

test("a cohort without credit is the only query", async () => {
  expect((await dial("test", false)).search).toBe("?traffic=test");
});

test("a client dial carries the cohort this process declared, and none without one", async () => {
  const { connectRelayClient } = await import("./connector.ts");
  const { declareRelayCohort } = await import("./wire/index.ts");
  const clientDial = async (): Promise<URL> => {
    dialed = Promise.withResolvers();
    const link = await connectRelayClient({ relayUrl: `http://127.0.0.1:${relay.port}`, hostId: "a".repeat(26) });
    link.close();
    return dialed.promise;
  };
  declareRelayCohort("internal");
  try {
    expect((await clientDial()).searchParams.get("traffic")).toBe("internal");
  } finally {
    declareRelayCohort(undefined);
  }
  expect((await clientDial()).searchParams.has("traffic")).toBe(false);
});
