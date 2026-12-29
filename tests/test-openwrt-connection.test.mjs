import { describe, expect, test } from 'bun:test';
import { testOrganizationOpenWrtConnection } from '../src/server/test-openwrt-connection.ts';
const org='11111111-1111-4111-8111-111111111111';
const device='22222222-2222-4222-8222-222222222222';
const user='33333333-3333-4333-8333-333333333333';
const site='44444444-4444-4444-8444-444444444444';
const ref='55555555-5555-4555-8555-555555555555';
const session={user:{id:user,email:'owner@example.com'},memberships:[{organizationId:org,role:'owner' as const}]};
const keyring={activeVersion:'v1',keys:{v1:Buffer.alloc(32,7)}};
const config={supabaseUrl:'https://project.supabase.co',serviceRoleKey:'service-role-secret'};
const encrypted=(await import('../src/server/device-secret-crypto.ts')).encryptDeviceSecret(
 {baseUrl:'https://router.example/',username:'admin',password:'router-secret'},
 {organizationId:org,deviceId:device,credentialRef:ref,vendor:'openwrt'},keyring);
function response(body:any,status=200){return Response.json(body,{status});}
function routerFetch(){
 return async (input:any,init:any)=>{
  const url=String(input);
  if(url.includes('/rest/v1/skylink_network_devices')) return response([{id:device,site_id:site,vendor:'openwrt',management_mode:'read_only',credential_ref:ref}]);
  if(url.includes('/rest/v1/skylink_device_secrets')) return response([{id:ref,organization_id:org,device_id:device,vendor:'openwrt',
    key_version:encrypted.keyVersion,ciphertext:encrypted.ciphertext,nonce:encrypted.nonce,auth_tag:encrypted.authTag}]);
  if(url.endsWith('/ubus')){
   const body=JSON.parse(init.body);
   if(body[1]==='session') return response([[0,'', {ubus_rpc_session:'a'.repeat(32)}]]);
   if(body[1]==='system'&&body[2]==='board') return response([[0,'',{hostname:'Test Router',model:'OpenWrt test'}]]);
   if(body[1]==='system'&&body[2]==='info') return response([[0,'',{uptime:123}]]);
   if(body[1]==='network.wireless') return response([[0,'',{radios:{radio0:{interfaces:[{ifname:'wlan0',up:true}]}}}]]);
   if(body[1]==='dhcp') return response([[0,'',{leases:[]}]]);
   if(body[1]==='hostapd.wlan0') return response([[0,'',{clients:{'AA:BB:CC:DD:EE:FF':{rx:1024,tx:2048}}}]]);
  }
  throw new Error('unexpected fetch');
 };
}
describe('read-only OpenWrt connection test',()=>{
 test('performs a live read-only health and connected-client check after authorization and allowlisting',async()=>{
  const result=await testOrganizationOpenWrtConnection(session,org,device,keyring,config,['router.example'],routerFetch());
  expect(result.ok).toBe(true);
  if(result.ok){
   expect(result.state).toBe('online');
   expect(result.deviceName).toBe('Test Router');
   expect(result.model).toBe('OpenWrt test');
   expect(result.connectedClientCount).toBe(1);
   expect(result.clientsRead).toBe(true);
   expect(result.source).toBe('live');
  }
 });
 test('denies viewers and refuses devices without read-only OpenWrt credentials',async()=>{
  const viewer={...session,memberships:[{organizationId:org,role:'viewer' as const}]};
  expect(await testOrganizationOpenWrtConnection(viewer,org,device,keyring,config,['router.example'],routerFetch()))
   .toEqual({ok:false,reason:'permission_denied'});
  const noRef=async(url:any,init:any)=>{
   if(String(url).includes('skylink_network_devices')) return response([{id:device,site_id:site,vendor:'openwrt',management_mode:'read_only',credential_ref:null}]);
   throw new Error('must not call');
  };
  expect(await testOrganizationOpenWrtConnection(session,org,device,keyring,config,['router.example'],noRef))
   .toEqual({ok:false,reason:'device_not_ready'});
 });
 test('rejects a router host that is not in the explicit allowlist',async()=>{
  const result=await testOrganizationOpenWrtConnection(session,org,device,keyring,config,[],routerFetch());
  expect(result).toEqual({ok:false,reason:'host_not_allowed'});
 });
});
