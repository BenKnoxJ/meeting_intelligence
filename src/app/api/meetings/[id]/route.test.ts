import { beforeEach, describe, expect, it } from "vitest";
import { vi } from "vitest";
import { DELETE } from "./route";

const holder: { rows?: () => unknown } = {};
vi.mock("../../../../lib/db/client", () => ({
  db: () => (() => holder.rows!()) as unknown,
}));

beforeEach(() => {
  delete holder.rows;
});

function req(id: string) {
  return DELETE(new Request(`http://test/api/meetings/${id}`, { method: "DELETE" }), {
    params: Promise.resolve({ id }),
  });
}

describe("DELETE /api/meetings/[id]", () => {
  it("rejects a non-numeric id", async () => {
    const res = await req("abc");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/positive whole number/i);
  });

  it("rejects a non-integer id", async () => {
    const res = await req("3.5");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/positive whole number/i);
  });

  it("rejects an id below one", async () => {
    const res = await req("0");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/positive whole number/i);
  });

  it("returns 404 when no meeting was deleted", async () => {
    holder.rows = () => Promise.resolve([]);
    const res = await req("7");
    expect(res.status).toBe(404);
    expect((await res.json()).error).toMatch(/no meeting/i);
  });

  it("deletes the meeting and reports its id", async () => {
    holder.rows = () => Promise.resolve([{ id: 7 }]);
    const res = await req("7");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: 7 });
  });

  it("hides internal errors behind a friendly message", async () => {
    holder.rows = () => Promise.reject(new Error("connect ECONNREFUSED 10.0.0.5:5432 password=hunter2"));
    const res = await req("7");
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).not.toContain("ECONNREFUSED");
    expect(body.error).not.toContain("hunter2");
  });
});
