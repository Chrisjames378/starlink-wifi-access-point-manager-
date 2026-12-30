import { describe, expect, test } from 'bun:test';
import { recordOpenWrtHealthObservation } from '../src/server/record-device-health.ts';

const org='11111111-1111-4111-8111-111111111111';
const device='22222222-2222-4222-8222-222222222222';
const site='44444444-4444-4444-8444-444444444444';
const config={supabaseUrl:'https://project.supabase.co',serviceRoleKey:'server-only'};
const observation={ok:true,state:'online',checkedAt:'2026-12-30T01:00:00.000Z',latencyMs:12,deviceName:'router',model:'model',connectedClientCount:3,clientsRead:true,source:'live'};
const response=(body,status=200)=>Response.json(body,{status});

describe('live OpenWrt health observation persistence',()=>{
 test('loads tenant-scoped device site from server and inserts a live sample',async()=>{
  const calls=[];
  const fetcher=async(url,init)=>{calls.push({url:String(url),init});return calls.length===1?response([{id:device,site_id:site}]):new Response(null,{status:201});};
  expect(await recordOpenWrtHealthObservation(org,device,observation,config,fetcher)).toBe(true);
  expect(calls).toHaveLength(2);
  const body=JSON.parse(calls[1].init.body);
  expect(body).toMatchObject({organization_id:org,site_id:site,device_id:device,connection_state:'online',observation_source:'live'});
  expect(calls[0].url).toContain('organization_id=eq.');
  expect(calls[1].init.headers.Authorization).toBe('Bearer server-only');
 });
 test('rejects simulated evidence and malformed identifiers before network access',async()=>{
  let calls=0;const fetcher=async()=>{calls++;return response([]);};
  expect(await recordOpenWrtHealthObservation(org,device,{...observation,source:'simulated'},config,fetcher)).toBe(false);
  expect(await recordOpenWrtHealthObservation('bad',device,observation,config,fetcher)).toBe(false);
  expect(calls).toBe(0);
 });
 test('fails closed when device lookup fails or does not match tenant device',async()=>{
  expect(await recordOpenWrtHealthObservation(org,device,observation,config,async()=>response([]))).toBe(false);
  expect(await recordOpenWrtHealthObservation(org,device,observation,config,async()=>response([{id:site,site_id:site}]))).toBe(false);
 });
 test('does not claim history was recorded when insert fails',async()=>{
  let calls=0;const fetcher=async()=>++calls===1?response([{id:device,site_id:site}]):response({},503);
  expect(await recordOpenWrtHealthObservation(org,device,observation,config,fetcher)).toBe(false);
 });
});
