import { afterEach, describe, expect, it, vi } from "vitest";
import { api, LiveTransportError } from "../../components/live/Shared";
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
describe("Live client transport",()=>{
  it("returns a confirmed response with one request",async()=>{const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({value:"A"})));vi.stubGlobal("fetch",fetcher);expect(await api("/vote",{value:"A"})).toEqual({value:"A"});expect(fetcher).toHaveBeenCalledTimes(1);});
  it("treats a server rejection as known, not a transport ambiguity",async()=>{vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(JSON.stringify({error:"Gesloten"}),{status:409})));try{await api("/vote",{});throw new Error("Unexpected success");}catch(error){expect(error).not.toBeInstanceOf(LiveTransportError);expect((error as Error).message).toBe("Gesloten");}});
  it("does not retry a lost POST response",async()=>{const fetcher=vi.fn().mockRejectedValue(new Error("network lost"));vi.stubGlobal("fetch",fetcher);await expect(api("/vote",{})).rejects.toBeInstanceOf(LiveTransportError);expect(fetcher).toHaveBeenCalledTimes(1);});
  it("treats malformed confirmation as uncertain",async()=>{vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response("not json")));await expect(api("/vote",{})).rejects.toBeInstanceOf(LiveTransportError);});
  it("treats server failures as uncertain",async()=>{vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(JSON.stringify({error:"Unavailable"}),{status:503})));await expect(api("/vote",{})).rejects.toBeInstanceOf(LiveTransportError);});
  it("bounds a stalled request and never retries it",async()=>{
    vi.useFakeTimers();const fetcher=vi.fn((_url,init)=>new Promise((_resolve,reject)=>init.signal.addEventListener("abort",()=>reject(new Error("aborted")))));vi.stubGlobal("fetch",fetcher);
    const pending=expect(api("/vote",{})).rejects.toBeInstanceOf(LiveTransportError);await vi.advanceTimersByTimeAsync(15001);await pending;expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
