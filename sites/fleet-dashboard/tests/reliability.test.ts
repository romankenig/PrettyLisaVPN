import { strict as assert } from "node:assert";
import { test } from "node:test";
import { clip, readHistory, summary, type History } from "../src/reliability.ts";
function history():History {return {schema:1,since:100,generated_at:200,cadence_seconds:15,max_hold_seconds:30,intervals:{service:[[100,130,"UP"],[130,145,"DOWN"],[145,200,"UP"]],timeweb:[],netcup:[],protection:[]},hours:[],events:[],days:[]};}
test("time availability differs from request count and preserves unknown coverage",()=>{const t=summary(history().intervals.service,0,200);assert.equal(t.percent,85);assert.equal(t.coverage,50);assert.equal(t.totals.UNKNOWN,100);assert.equal(t.totals.DOWN,15);assert.equal(t.incidents,1);});
test("zoom clips durations without inventing evidence",()=>{const t=summary(history().intervals.service,135,150);assert.equal(t.totals.DOWN,10);assert.equal(t.totals.UP,5);assert.equal(t.longest,10);});
test("gaps separate outages and healthy reserve counts as healthy",()=>{assert.equal(summary([[0,15,"DOWN"],[30,45,"DOWN"]],0,45).incidents,2);assert.equal(summary([[0,15,"STANDBY"]],0,15).percent,100);});
test("stale snapshot leaves future time unknown",()=>{assert.deepEqual(clip([[0,15,"UP"]],0,30),[[0,15,"UP"],[15,30,"UNKNOWN"]]);});
test("parser accepts history and rejects overlap, future, inconsistent diagnostics",()=>{assert.equal(readHistory(history()).schema,1);let h=history();h.intervals.service.push([190,200,"UP"]);assert.throws(()=>readHistory(h));h=history();h.intervals.service[0][1]=201;assert.throws(()=>readHistory(h));h=history();h.hours=[{at:0,checks:1,failed:2,http5xx:0,http4xx:0,transport:0,p50:null,p95:null,lag:{timeweb:null,netcup:null}}];assert.throws(()=>readHistory(h));});
