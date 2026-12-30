import { describe, expect, test } from 'bun:test';
import { getOrganizationDeviceHealth } from '../src/server/org-device-health.ts';

const org='11111111-1111-4111-8111-111111111111';
const device='22222222-2222-4222-8222-222222222222';
const user='33333333-3333-4333-8333-333333333333';
const start=Date.parse('2026-12-30T00:00:00.000Z');
const minute=60_000;
const session={user:{id:user,email:'owner@example.com'},memberships:[{organizationId:org,role:'owner'}]};
const config={supabaseUrl:'https://project.supabase.co',serviceRoleKey:'server-only'};
const row=(at,state,source='live')=>({device_id:device,connection_state:state,observation_source:source,observed_at:new Date(start+at*minute).toISOString()});
const response=(body,status=200)=>Response.json(body,{status});

describe('tenant-scoped device health reports',()=>{
 test('loads tenant-filtered observations and derives uptime plus recovery events',async()=>{
  let requestUrl='';
  const result=await getOrganizationDeviceHealth(session,org,config,{since:new Date(start).toISOString(),nowMs:start+12*minute,
   fetcher:async(url)=>{requestUrl=String(url);return response([row(0,'online'),row(5,'offline'),row(10,'online')]);}});
  expect(requestUrl).toContain('organization_id=eq.');
  expect(result.reports).toHaveLength(1);
  expect(result.reports[0].uptime.availabilityPercent).toBeCloseTo(10/12*100);
  expect(result.reports[0].incidents[0]).toMatchObject({status:'recovered',severity:'outage'});
 });
 test('never treats non-live samples as uptime or outage evidence',async()=>{
  const result=await getOrganizationDeviceHealth(session,org,config,{since:new Date(start).toISOString(),nowMs:start+10*minute,
   fetcher:async()=>response([row(0,'offline','simulated'),row(2,'online','cached')])});
  expect(result.reports[0].uptime.sampleCount).toBe(0);
  expect(result.reports[0].uptime.availabilityPercent).toBeNull();
  expect(result.reports[0].incidents).toHaveLength(0);
 });
 test('denies non-members and invalid windows before querying',async()=>{
  const viewerless={...session,memberships:[]};let calls=0;
  await expect(getOrganizationDeviceHealth(viewerless,org,config,{nowMs:start,fetcher:async()=>{calls++;return response([]);}})).rejects.toThrow('organization_network_read_denied');
  await expect(getOrganizationDeviceHealth(session,org,config,{since:new Date(start-8*86400000).toISOString(),nowMs:start,fetcher:async()=>{calls++;return response([]);}})).rejects.toThrow('invalid_health_window');
  expect(calls).toBe(0);
 });
 test('fails closed on provider errors and invalid rows',async()=>{
  await expect(getOrganizationDeviceHealth(session,org,config,{nowMs:start,fetcher:async()=>response({},503)})).rejects.toThrow('organization_health_lookup_failed');
  const result=await getOrganizationDeviceHealth(session,org,config,{nowMs:start+minute,fetcher:async()=>response([{device_id:'bad',connection_state:'online',observation_source:'live',observed_at:new Date(start).toISOString()}])});
  expect(result.reports).toHaveLength(0);
 });
});


describe('device health history HTTP route boundary', () => {
  test('requires bearer identity and tenant network read permission', async () => {
    const { readFile } = await import('node:fs/promises');
    const server = await readFile(new URL('../server.ts', import.meta.url), 'utf8');
    expect(server).toContain("app.get('/api/org/:organizationId/network/health-history'");
    expect(server).toContain('getOrganizationDeviceHealth(session, req.params.organizationId, config, { since })');
    expect(server).toContain("access.capabilities.includes('network:read')");
  });
  test('prevents browser caching of customer health history', async () => {
    const { readFile } = await import('node:fs/promises');
    const server = await readFile(new URL('../server.ts', import.meta.url), 'utf8');
    const start = server.indexOf("app.get('/api/org/:organizationId/network/health-history'");
    const end = server.indexOf("app.get('/api/satellites/tle'", start);
    const route = server.slice(start, end);
    expect(route).toContain("res.setHeader('Cache-Control', 'no-store')");
    expect(route).toContain("res.setHeader('Pragma', 'no-cache')");
  });
});
