import { useEffect, useState } from 'react';
import { Activity, LockKeyhole, RefreshCw, Server, ShieldCheck } from 'lucide-react';
import { buildNetworkHealthAlerts } from '../network/health-alerts';
import { diagnoseNetwork } from '../network/diagnostics';
import { formatMacAddressForDisplay } from '../network/privacy';
import { createSkyLinkApi, SkyLinkApiError, type SkyLinkCustomerSession, type SkyLinkNetworkOverview, type SkyLinkOrganizationAccess, type SkyLinkClientTrafficSummary, type SkyLinkDeviceHealthReport } from '../client/skylink-api';

const api = createSkyLinkApi();

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let amount = value / 1024;
  let index = 0;
  while (amount >= 1024 && index < units.length - 1) { amount /= 1024; index++; }
  return `${amount.toFixed(1)} ${units[index]}`;
}
function formatRate(value: number | null): string { return value === null ? 'Awaiting another sample' : `${formatBytes(value)}/s`; }

export function NetworkWorkspaceView() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [refreshToken, setRefreshToken] = useState('');
  const [expiresAt, setExpiresAt] = useState(0);
  const [session, setSession] = useState<SkyLinkCustomerSession | null>(null);
  const [organizationId, setOrganizationId] = useState('');
  const [overview, setOverview] = useState<SkyLinkNetworkOverview | null>(null);
  const [traffic, setTraffic] = useState<SkyLinkClientTrafficSummary[]>([]);
  const [trafficError, setTrafficError] = useState('');
  const [healthReports, setHealthReports] = useState<SkyLinkDeviceHealthReport[]>([]);
  const [healthError, setHealthError] = useState('');
  const [access, setAccess] = useState<SkyLinkOrganizationAccess | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [showMacAddresses, setShowMacAddresses] = useState(false);
  const [registrationSiteId, setRegistrationSiteId] = useState('');
  const [registrationVendor, setRegistrationVendor] = useState('openwrt');
  const [registrationName, setRegistrationName] = useState('');
  const [registrationModel, setRegistrationModel] = useState('');
  const [registrationMessage, setRegistrationMessage] = useState('');
  const [credentialDeviceId, setCredentialDeviceId] = useState('');
  const [routerBaseUrl, setRouterBaseUrl] = useState('');
  const [routerUsername, setRouterUsername] = useState('');
  const [routerPassword, setRouterPassword] = useState('');
  const [credentialMessage, setCredentialMessage] = useState('');
  const [testingDeviceId, setTestingDeviceId] = useState('');
  const [connectionResults, setConnectionResults] = useState<Record<string, { error?: string; state?: 'online' | 'offline' | 'degraded' | 'error'; checkedAt?: string; latencyMs?: number | null; deviceName?: string | null; model?: string | null; connectedClientCount?: number | null; clientsRead?: boolean; source?: 'live' } | undefined>>({});

  async function requestRecovery() {
    setBusy(true); setError(''); setRecoveryMessage('');
    try {
      await api.requestPasswordRecovery(email);
      setRecoveryMessage('If an account exists for that address, recovery instructions will be sent. Check your inbox and spam folder.');
    } catch (cause) {
      setError(cause instanceof SkyLinkApiError ? cause.message : 'Password recovery is temporarily unavailable.');
    } finally { setBusy(false); }
  }

  async function connect() {
    setBusy(true); setError(''); setOverview(null); setTraffic([]); setHealthReports([]); setHealthError(''); setAccess(null); setSession(null); setOrganizationId('');
    try {
      const credentials = await api.signInCustomer(email, password);
      setToken(credentials.accessToken);
      setRefreshToken(credentials.refreshToken);
      setExpiresAt(Date.now() + credentials.expiresIn * 1000);
      setPassword('');
      const result = await api.getCustomerSession(credentials.accessToken);
      setSession(result);
      setAccess(null);
      setOrganizationId(result.memberships[0]?.organizationId ?? '');
      if (!result.memberships.length) setError('This account is not yet a member of a SkyLink organization.');
    } catch (cause) {
      setToken(''); setRefreshToken(''); setExpiresAt(0); setPassword('');
      setSession(null);
      setAccess(null);
      setError(cause instanceof SkyLinkApiError ? cause.message : 'Could not verify this session. Check the service configuration and token.');
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (!token || !refreshToken || !expiresAt) return;
    const delay = Math.max(0, expiresAt - Date.now() - 60_000);
    const timer = window.setTimeout(async () => {
      try {
        const next = await api.refreshCustomerSession(refreshToken);
        if (session && next.user.id !== session.user.id) throw new Error('customer_session_identity_changed');
        setToken(next.accessToken);
        setRefreshToken(next.refreshToken);
        setExpiresAt(Date.now() + next.expiresIn * 1000);
      } catch {
        setToken(''); setRefreshToken(''); setExpiresAt(0);
        setSession(null); setOrganizationId(''); setOverview(null); setTraffic([]); setHealthReports([]); setHealthError(''); setAccess(null);
        setError('Your session expired or could not be refreshed. Please sign in again.');
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [token, refreshToken, expiresAt, session]);

  async function loadNetwork() {
    if (!organizationId) return;
    setBusy(true); setError(''); setOverview(null); setTraffic([]); setTrafficError(''); setHealthReports([]); setHealthError('');
    try {
      const permissions = await api.getOrganizationAccess(organizationId, token);
      setAccess(permissions);
      if (!permissions.capabilities.includes('network:read')) {
        setOverview(null); setTraffic([]); setTrafficError('');
        setError('Your organization role does not include network read access.');
        return;
      }
      const result = await api.getNetworkOverview(organizationId, token);
      setOverview(result);
      try {
        const trafficResult = await api.getClientTraffic(organizationId, token);
        setTraffic(trafficResult);
        setTrafficError('');
      } catch {
        setTraffic([]);
        setTrafficError('Traffic analytics are temporarily unavailable. The network overview is still available.');
      }
      try {
        const health = await api.getDeviceHealthHistory(organizationId, token);
        setHealthReports(health);
        setHealthError('');
      } catch {
        setHealthReports([]);
        setHealthError('Health history is unavailable. Check that the SkyLink health-history migration has been applied and ingestion is configured.');
      }
    } catch (cause) {
      setError(cause instanceof SkyLinkApiError ? cause.message : 'Network data could not be loaded.');
    } finally { setBusy(false); }
  }

  async function registerDevice() {
    const selectedSiteId = registrationSiteId || overview?.sites[0]?.id || '';
    if (!session || !organizationId || !selectedSiteId || !access?.capabilities.includes('network:manage')) return;
    setBusy(true); setError(''); setRegistrationMessage('');
    try {
      const result = await api.registerNetworkDevice(organizationId, token, { siteId: selectedSiteId, vendor: registrationVendor, displayName: registrationName, model: registrationModel || undefined });
      setRegistrationName(''); setRegistrationModel('');
      setRegistrationMessage(result.created ? 'Device registered in read-only mode. It is not connected to the router yet.' : 'This registration was already completed.');
      await loadNetwork();
    } catch (cause) { setError(cause instanceof SkyLinkApiError ? cause.message : 'Device registration could not be completed.'); }
    finally { setBusy(false); }
  }
  async function saveOpenWrtCredentials() {
    const targetDeviceId = credentialDeviceId || overview?.devices.find(device => device.vendor === 'openwrt' && device.managementMode === 'read_only')?.id || '';
    if (!session || !organizationId || !targetDeviceId || !access?.capabilities.includes('network:manage')) return;
    setBusy(true); setError(''); setCredentialMessage('');
    try {
      const result = await api.saveOpenWrtCredentials(organizationId, targetDeviceId, token, {
        baseUrl: routerBaseUrl, username: routerUsername, password: routerPassword,
      });
      setRouterPassword('');
      setConnectionResults(previous => { const next = { ...previous }; delete next[targetDeviceId]; return next; });
      setCredentialMessage(result.rotated ? 'Router credentials were securely rotated. Connection state remains unverified.' : 'Router credentials were encrypted and stored. The router has not been contacted yet.');
    } catch (cause) {
      setError(cause instanceof SkyLinkApiError ? cause.message : 'Router credentials could not be saved.');
    } finally { setBusy(false); }
  }

  async function testOpenWrtConnection(deviceId: string) {
    if (!organizationId || !token || !access?.capabilities.includes('network:manage')) return;
    setTestingDeviceId(deviceId);
    setConnectionResults(previous => { const next = { ...previous }; delete next[deviceId]; return next; });
    try {
      const result = await api.testNetworkDeviceConnection(organizationId, deviceId, token);
      setConnectionResults(previous => ({ ...previous, [deviceId]: result }));
    } catch (cause) {
      setConnectionResults(previous => ({
        ...previous,
        [deviceId]: { error: cause instanceof SkyLinkApiError ? cause.message : 'The router connection test failed.' },
      }));
    } finally { setTestingDeviceId(''); }
  }

  async function disconnect() {
    const activeToken = token;
    setToken(''); setRefreshToken(''); setExpiresAt(0); setEmail(''); setPassword('');
    setSession(null); setOrganizationId(''); setOverview(null); setTraffic([]); setAccess(null); setError(''); setShowMacAddresses(false); setRegistrationSiteId(''); setRegistrationMessage(''); setCredentialDeviceId(''); setRouterBaseUrl(''); setRouterUsername(''); setRouterPassword(''); setCredentialMessage(''); setConnectionResults({});
    if (activeToken) {
      try { await api.signOutCustomer(activeToken); }
      catch { setError('Disconnected locally, but the server could not confirm session revocation.'); }
    }
  }

  const onlineDevices = overview?.devices.filter(device => device.connectionState === 'online').length ?? 0;
  const attentionDevices = overview?.devices.filter(device => ['offline', 'degraded', 'error'].includes(device.connectionState)).length ?? 0;
  const staleTelemetryDevices = overview?.devices.filter(device => device.telemetryFreshness === 'stale').length ?? 0;
  const healthAlerts = overview ? buildNetworkHealthAlerts(overview.devices, overview.clients) : [];
  const diagnostics = overview ? diagnoseNetwork(overview.devices, overview.clients, traffic) : [];

  return <section className="space-y-5">
    <header>
      <div className="flex items-center gap-2 text-sky-500"><ShieldCheck className="h-5 w-5"/><span className="text-xs font-semibold uppercase tracking-widest">Customer workspace</span></div>
      <h2 className="mt-2 text-xl font-semibold">Your network</h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Read-only organization overview. This view displays database-backed records only; it never labels demo telemetry as live hardware data.</p>
    </header>
    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D131F]">
      <div className="flex items-center gap-2 text-sm font-semibold"><LockKeyhole className="h-4 w-4"/> Secure session</div>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Sign in through the SkyLink server using your Supabase customer account. Passwords and session tokens are kept in component memory only and are never written to browser storage.</p>
      <label className="mt-4 block text-xs font-medium">Email address</label>
      <input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-sky-500 dark:border-slate-700"/>
      <label className="mt-3 block text-xs font-medium">Password</label>
      <input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Your account password" className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-sky-500 dark:border-slate-700"/>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy || !email.trim() || password.length < 8} onClick={connect} className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Signing in…' : 'Sign in securely'}</button>
        {!session && <button type="button" disabled={busy || !email.trim()} onClick={requestRecovery} className="rounded-lg border border-slate-300 px-4 py-2 text-sm dark:border-slate-700">Forgot password?</button>}
        {session && <button type="button" onClick={disconnect} className="rounded-lg border border-slate-300 px-4 py-2 text-sm dark:border-slate-700">Disconnect</button>}
        {session && <span className="text-xs text-emerald-600 dark:text-emerald-400">Session verified · {session.memberships.length} organization(s) · auto-refresh enabled</span>}
      </div>
      {session && session.memberships.length > 0 && <div className="mt-4">
        <label className="block text-xs font-medium">Organization</label>
        <select value={organizationId} onChange={e => {setOrganizationId(e.target.value);setAccess(null);setOverview(null);setTraffic([]);setHealthReports([]);setHealthError('');setRegistrationSiteId('');setRegistrationMessage('');setCredentialDeviceId('');setRouterBaseUrl('');setRouterUsername('');setRouterPassword('');setCredentialMessage('');setConnectionResults({});}} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700">
          {session.memberships.map(m => <option key={m.organizationId} value={m.organizationId}>{m.organizationId} · {m.role}</option>)}
        </select>
        {access && <p className="mt-2 text-xs text-slate-500">Verified role: {access.role} · {access.capabilities.length} capabilities</p>}
        <button type="button" disabled={busy || !organizationId} onClick={loadNetwork} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-sky-500/50 px-4 py-2 text-sm font-semibold text-sky-600 disabled:opacity-50 dark:text-sky-400"><RefreshCw className="h-4 w-4"/> Load network</button>
      </div>}
      {recoveryMessage && <p role="status" className="mt-4 rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 text-sm text-sky-700 dark:text-sky-300">{recoveryMessage}</p>}
      {error && <p role="alert" className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-300">{error}</p>}
    </div>
    {overview && <div className="grid gap-4 md:grid-cols-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]"><div className="flex items-center gap-2 text-xs text-slate-500"><Activity className="h-4 w-4"/> Data source</div><p className="mt-2 font-semibold">Supabase records</p><p className="text-xs text-slate-500">Fetched from authenticated organization scope</p></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]"><div className="flex items-center gap-2 text-xs text-slate-500"><Server className="h-4 w-4"/> Sites</div><p className="mt-2 text-2xl font-semibold">{overview.sites.length}</p></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]"><div className="flex items-center gap-2 text-xs text-slate-500"><Activity className="h-4 w-4"/> Registered devices</div><p className="mt-2 text-2xl font-semibold">{overview.devices.length}</p></div>
    </div>}
    {overview && <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]">
        <p className="text-xs text-slate-500">Registered devices online</p>
        <p className="mt-1 text-2xl font-semibold">{onlineDevices}</p>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]">
        <p className="text-xs text-slate-500">Devices needing attention</p>
        <p className="mt-1 text-2xl font-semibold">{attentionDevices}</p>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]">
        <p className="text-xs text-slate-500">Stale telemetry (over 15 min)</p>
        <p className="mt-1 text-2xl font-semibold">{staleTelemetryDevices}</p>
      </div>
    </div>}
    {overview && <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="font-semibold">Uptime and incident history</h3><p className="mt-1 text-xs text-slate-500">Calculated from stored live observations only. Missing telemetry is shown as unknown, not downtime or recovery.</p></div>
        <span className="text-xs text-slate-500">{healthReports.length} device report(s)</span>
      </div>
      {healthError && <p role="status" className="mt-3 rounded-lg border border-amber-500/30 p-3 text-xs text-amber-600">{healthError}</p>}
      {healthReports.length > 0 && <div className="mt-3 space-y-3">
        {healthReports.map(report => {
          const device = overview.devices.find(item => item.id === report.deviceId);
          const u = report.uptime;
          const recent = report.incidents.slice(-3).reverse();
          return <article key={report.deviceId} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">{device?.displayName ?? 'Network device'}</h4><span className="text-xs text-slate-500">{u.sampleCount} live sample(s)</span></div>
            <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div><p className="text-[11px] text-slate-500">Availability</p><p className="text-lg font-semibold">{u.availabilityPercent === null ? 'Unknown' : u.availabilityPercent.toFixed(1) + '%'}</p></div>
              <div><p className="text-[11px] text-slate-500">Coverage</p><p className="text-lg font-semibold">{u.coveragePercent.toFixed(1)}%</p></div>
              <div><p className="text-[11px] text-slate-500">Offline</p><p className="text-lg font-semibold">{Math.round(u.offlineMs / 60000)} min</p></div>
              <div><p className="text-[11px] text-slate-500">Unknown time</p><p className="text-lg font-semibold">{Math.round(u.unknownMs / 60000)} min</p></div>
            </div>
            {recent.length > 0 ? <div className="mt-3 border-t border-slate-100 pt-2 dark:border-slate-800"><p className="text-xs font-semibold">Recent incidents</p>{recent.map(incident => <div key={incident.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs"><span>{incident.severity} · {incident.lastState} · {new Date(incident.startedAt).toLocaleString()}</span><span className={incident.status === 'recovered' ? 'text-emerald-600' : incident.status === 'open' ? 'text-amber-600' : 'text-slate-500'}>{incident.status === 'recovered' ? 'Recovered' : incident.status === 'open' ? 'Open' : 'Evidence gap / unknown'}</span></div>)}</div> : <p className="mt-3 text-xs text-slate-500">No incidents derived from the available live samples.</p>}
          </article>;
        })}
      </div>}
      {!healthError && healthReports.length === 0 && <p className="mt-3 text-xs text-slate-500">No health-history observations are available for this period.</p>}
    </section>}
    {overview && <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">Unified site inventory</h3>
        <span className="text-xs text-slate-500">Database records · read only</span>
      </div>
      {overview.sites.length ? overview.sites.map(site => {
        const siteDevices = overview.devices.filter(device => device.siteId === site.id);
        return <section key={site.id} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h4 className="font-semibold">{site.name}</h4><p className="text-xs text-slate-500">{site.timezone}</p></div>
            <span className="text-xs text-slate-500">{siteDevices.length} device(s)</span>
          </div>
          {siteDevices.length ? <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {siteDevices.map(device => <article key={device.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-sm">{device.displayName}</p>
                <span className={`rounded-full px-2 py-1 text-xs ${device.connectionState === 'online' ? 'bg-emerald-500/10 text-emerald-600' : device.connectionState === 'unconfigured' ? 'bg-slate-500/10 text-slate-500' : 'bg-amber-500/10 text-amber-600'}`}>{device.connectionState}</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">{device.vendor} · {device.model ?? 'Model not supplied'} · {device.managementMode.replace('_', ' ')}</p>
              <p className="mt-1 text-xs text-slate-500">Last seen: {device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'Not yet recorded'} · Telemetry: <span className={device.telemetryFreshness === 'recent' ? 'text-emerald-600' : device.telemetryFreshness === 'stale' ? 'text-amber-600' : 'text-slate-500'}>{device.telemetryFreshness === 'recent' ? 'recent (15 min)' : device.telemetryFreshness === 'stale' ? 'stale' : 'unknown'}</span> · Updated: {new Date(device.updatedAt).toLocaleString()}</p>
              {device.capabilities.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{device.capabilities.map(capability => <span key={capability} className="rounded bg-slate-100 px-2 py-1 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">{capability}</span>)}</div>}
              {device.vendor === 'openwrt' && device.managementMode === 'read_only' && access?.capabilities.includes('network:manage') && <div className="mt-3">
                <button type="button" disabled={testingDeviceId === device.id} onClick={() => testOpenWrtConnection(device.id)} className="rounded-lg border border-sky-500/50 px-3 py-2 text-xs font-semibold text-sky-600 disabled:opacity-50 dark:text-sky-400">{testingDeviceId === device.id ? 'Testing read-only connection…' : 'Test OpenWrt connection'}</button>
                {connectionResults[device.id] && (connectionResults[device.id]?.error
                  ? <p role="alert" className="mt-2 text-xs text-amber-600">{connectionResults[device.id]?.error}</p>
                  : <div role="status" className="mt-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                      <p className="font-semibold">{(connectionResults[device.id]?.state ?? 'unknown').toUpperCase()} · live probe</p>
                      <p className="mt-1 text-slate-500">{connectionResults[device.id]?.deviceName ?? device.displayName}{connectionResults[device.id]?.model ? ` · ${connectionResults[device.id]?.model}` : ''}</p>
                      <p className="mt-1 text-slate-500">Latency: {connectionResults[device.id]?.latencyMs == null ? 'unavailable' : `${connectionResults[device.id]?.latencyMs} ms`} · Connected clients: {connectionResults[device.id]?.connectedClientCount == null ? 'not read' : connectionResults[device.id]?.connectedClientCount} · Client inventory: {connectionResults[device.id]?.clientsRead ? 'read successfully' : 'not available'}</p>
                      <p className="mt-1 text-slate-500">Checked: {new Date(connectionResults[device.id]?.checkedAt ?? '').toLocaleString()}</p>
                    </div>)}
              </div>}
            </article>)}
          </div> : <p className="mt-3 text-sm text-slate-500">No devices registered at this site.</p>}
        </section>;
      }) : <p className="rounded-xl border border-slate-200 p-4 text-sm text-slate-500 dark:border-slate-800">No sites registered yet.</p>}
      {overview.devices.some(device => !overview.sites.some(site => site.id === device.siteId)) && <section className="rounded-xl border border-amber-500/30 p-4">
        <h4 className="font-semibold text-sm">Unassigned site records</h4>
        <p className="mt-1 text-xs text-slate-500">Some device records reference a site that is not in this overview. They are shown separately rather than silently hidden.</p>
        {overview.devices.filter(device => !overview.sites.some(site => site.id === device.siteId)).map(device => <p key={device.id} className="mt-2 text-sm">{device.displayName} · {device.vendor} · {device.connectionState}</p>)}
      </section>}
      {!overview.devices.length && <p className="text-sm text-slate-500">No devices registered yet. No live router connection is implied.</p>}
    </div>}
    {overview && access?.capabilities.includes('network:manage') && <section className="rounded-xl border border-sky-500/30 bg-white p-4 dark:bg-[#0D131F]">
      <div className="flex items-center gap-2"><Server className="h-4 w-4 text-sky-500"/><h3 className="font-semibold">Register a network device</h3></div>
      <p className="mt-1 text-xs text-slate-500">Add a device to your organization inventory. Registration is read-only and does not connect to or change router settings.</p>
      {overview.sites.length ? <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium">Site<select value={registrationSiteId || overview.sites[0].id} onChange={e => setRegistrationSiteId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700">{overview.sites.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}</select></label>
        <label className="text-xs font-medium">Device vendor<select value={registrationVendor} onChange={e => setRegistrationVendor(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"><option value="openwrt">OpenWrt</option><option value="starlink">Starlink</option><option value="mikrotik">MikroTik</option><option value="unifi">UniFi</option><option value="omada">TP-Link Omada</option><option value="cisco">Cisco</option><option value="aruba">Aruba</option><option value="ruckus">Ruckus</option><option value="cambium">Cambium</option><option value="grandstream">Grandstream</option><option value="glinet">GL.iNet</option><option value="pfsense">pfSense</option><option value="opnsense">OPNsense</option><option value="other">Other</option></select></label>
        <label className="text-xs font-medium">Device name<input value={registrationName} onChange={e => setRegistrationName(e.target.value)} maxLength={120} placeholder="e.g. Main office access point" className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"/></label>
        <label className="text-xs font-medium">Model (optional)<input value={registrationModel} onChange={e => setRegistrationModel(e.target.value)} maxLength={120} placeholder="e.g. GL-MT6000" className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"/></label>
      </div> : <p className="mt-3 text-sm text-amber-600">Create a site before registering a device.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-3"><button type="button" disabled={busy || !overview.sites.length || !registrationName.trim() || registrationName.length > 120 || registrationModel.length > 120} onClick={registerDevice} className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Registering…' : 'Register read-only device'}</button><span className="text-xs text-slate-500">New devices start unconfigured with no control capabilities.</span></div>
      {registrationMessage && <p role="status" className="mt-3 text-sm text-emerald-600">{registrationMessage}</p>}
    </section>}
    {overview && access?.capabilities.includes('network:manage') && overview.devices.some(device => device.vendor === 'openwrt' && device.managementMode === 'read_only') && <section className="rounded-xl border border-sky-500/30 bg-white p-4 dark:bg-[#0D131F]">
      <div className="flex items-center gap-2"><LockKeyhole className="h-4 w-4 text-sky-500"/><h3 className="font-semibold">Secure OpenWrt credentials</h3></div>
      <p className="mt-1 text-xs text-slate-500">Credentials are sent over HTTPS and encrypted by the server before storage. They are never saved in browser storage. Saving credentials does not connect to or change router settings.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium">OpenWrt device<select value={credentialDeviceId || overview.devices.find(device => device.vendor === 'openwrt' && device.managementMode === 'read_only')?.id || ''} onChange={e => setCredentialDeviceId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700">{overview.devices.filter(device => device.vendor === 'openwrt' && device.managementMode === 'read_only').map(device => <option key={device.id} value={device.id}>{device.displayName}</option>)}</select></label>
        <label className="text-xs font-medium">HTTPS router address<input value={routerBaseUrl} onChange={e => setRouterBaseUrl(e.target.value)} placeholder="https://router.example" autoComplete="url" className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"/></label>
        <label className="text-xs font-medium">Router username<input value={routerUsername} onChange={e => setRouterUsername(e.target.value)} maxLength={128} autoComplete="username" className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"/></label>
        <label className="text-xs font-medium">Router password<input type="password" value={routerPassword} onChange={e => setRouterPassword(e.target.value)} maxLength={256} autoComplete="new-password" className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"/></label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3"><button type="button" disabled={busy || !routerBaseUrl.trim() || !routerUsername.trim() || !routerPassword || !(credentialDeviceId || overview.devices.find(device => device.vendor === 'openwrt' && device.managementMode === 'read_only')?.id)} onClick={saveOpenWrtCredentials} className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Encrypting and saving…' : 'Save encrypted credentials'}</button><span className="text-xs text-slate-500">Read-only connection checks only · no router configuration commands</span></div>
      {credentialMessage && <p role="status" className="mt-3 text-sm text-emerald-600">{credentialMessage}</p>}
    </section>}
    {overview && <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="font-semibold">Network health alerts</h3><p className="text-xs text-slate-500">Derived from stored device status and last-seen observations · read only</p></div>
        <span className="text-xs text-slate-500">{healthAlerts.length} item(s) need attention</span>
      </div>
      {healthAlerts.length ? <div className="mt-3 space-y-2">
        {healthAlerts.map(alert => <article key={alert.id} className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${alert.severity === "critical" ? "bg-red-500" : alert.severity === "warning" ? "bg-amber-500" : "bg-sky-500"}`} />
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-medium">{alert.subject}</p><span className="text-[10px] uppercase tracking-wide text-slate-500">{alert.severity}</span></div><p className="mt-1 text-sm text-slate-500">{alert.detail}</p><p className="mt-1 text-[11px] text-slate-500">{alert.observedAt ? `Last observation: ${new Date(alert.observedAt).toLocaleString()}` : "No valid observation time"} · Source: stored Supabase record</p></div>
        </article>)}
      </div> : <p className="mt-3 text-sm text-slate-500">No current attention flags in the stored network records.</p>}
      <p className="mt-3 text-[11px] text-slate-500">These are freshness indicators, not active probes. They do not confirm current physical connectivity.</p>
    </section>}
    {overview && <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">Network diagnostics</h3><p className="text-xs text-slate-500">Explainable troubleshooting guidance based on recorded observations</p></div><span className="text-xs text-slate-500">{diagnostics.length} finding(s)</span></div>
      {diagnostics.length ? <div className="mt-3 space-y-3">{diagnostics.map(item => <article key={item.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2"><span className={`rounded px-2 py-1 text-[10px] uppercase ${item.severity === "warning" ? "bg-amber-500/10 text-amber-600" : "bg-sky-500/10 text-sky-600"}`}>{item.severity}</span><h4 className="text-sm font-semibold">{item.title}</h4></div>
        <p className="mt-2 text-xs text-slate-500">Evidence: {item.evidence}</p><p className="mt-2 text-sm"><span className="font-medium">Suggested check:</span> {item.recommendation}</p>
      </article>)}</div> : <p className="mt-3 text-sm text-slate-500">No diagnostic findings from the available records. This does not certify the network is healthy.</p>}
      <p className="mt-3 text-[11px] text-slate-500">Rule-based guidance only — no generative AI inference, active probing or automatic router changes are performed.</p>
    </section>}
    {overview && <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="font-semibold">Client traffic intelligence</h3><p className="text-xs text-slate-500">Calculated from consecutive live cumulative counters · last 24 hours</p></div>
        <span className="text-xs text-slate-500">{traffic.length} client(s) with traffic samples</span>
      </div>
      {trafficError ? <p className="mt-3 text-sm text-amber-600">{trafficError}</p> : null}{traffic.length ? <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
        {traffic.map(item => {
          const client = overview.clients.find(entry => entry.id === item.clientId);
          return <article key={item.clientId} className="py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-medium">{client?.hostname ?? "Client record"}</p><span className="text-xs text-slate-500">{item.samples} live samples</span></div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/60"><p className="text-xs text-slate-500">Download rate</p><p className="mt-1 text-lg font-semibold">{formatRate(item.receiveBytesPerSecond)}</p><p className="text-xs text-slate-500">{formatBytes(item.receivedBytes)} observed</p></div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/60"><p className="text-xs text-slate-500">Upload rate</p><p className="mt-1 text-lg font-semibold">{formatRate(item.sendBytesPerSecond)}</p><p className="text-xs text-slate-500">{formatBytes(item.sentBytes)} observed</p></div>
            </div>
            {item.hourlyTrend.length > 0 && <div className="mt-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              <p className="text-xs font-medium">Hourly traffic history (UTC)</p>
              <div className="mt-2 space-y-2">
                {item.hourlyTrend.slice(-6).map(bucket => <div key={bucket.hour} className="grid grid-cols-[5rem_1fr_1fr] gap-2 text-xs">
                  <span className="text-slate-500">{new Date(bucket.hour).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })}</span>
                  <span>↓ {formatBytes(bucket.receivedBytes)}</span>
                  <span>↑ {formatBytes(bucket.sentBytes)}</span>
                </div>)}
              </div>
              <p className="mt-2 text-[10px] text-slate-500">Completed counter intervals grouped by UTC hour; empty hours are omitted.</p>
            </div>}
            <p className="mt-2 text-xs text-slate-500">Last sample: {new Date(item.latestObservedAt).toLocaleString()} · Counter resets: {item.counterResets}</p>
          </article>;
        })}
      </div> : <p className="mt-3 text-sm text-slate-500">No live traffic samples are available yet. Rates will appear after at least two valid observations from a connected router.</p>}
    </section>}
    {overview && <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="font-semibold">Connected-client inventory</h3><p className="text-xs text-slate-500">Tenant-scoped records · read only · source-labelled</p></div>
        <div className="flex items-center gap-3"><span className="text-xs text-slate-500">{overview.clients.length} client record(s)</span>{overview.clients.length > 0 && <button type="button" onClick={() => setShowMacAddresses(value => !value)} aria-pressed={showMacAddresses} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700">{showMacAddresses ? 'Hide MACs' : 'Reveal MACs'}</button>}</div>
      </div>
      {overview.clients.length ? <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
        {overview.clients.map(client => {
          const site = overview.sites.find(item => item.id === client.siteId);
          const accessPoint = client.accessPointId ? overview.devices.find(item => item.id === client.accessPointId) : null;
          return <article key={client.id} className="py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">{client.hostname ?? 'Unnamed client'}</p>
              <span className={`rounded-full px-2 py-1 text-[10px] uppercase tracking-wide ${client.observationSource === 'live' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-slate-500/10 text-slate-500'}`}>{client.observationSource}</span>
            </div>
            <p className="mt-1 text-xs text-slate-500">MAC {formatMacAddressForDisplay(client.macAddress, showMacAddresses)} · {client.ipAddress ?? 'IP not recorded'} · {client.vendorHint ?? 'Vendor unknown'}</p>
            <p className="mt-1 text-xs text-slate-500">Site: {site?.name ?? 'Unassigned site'} · Access point: {accessPoint?.displayName ?? (client.accessPointId ? 'Unlisted device' : 'Not associated')}</p>
            <p className="mt-1 text-xs text-slate-500">Last observed: {client.lastSeenAt ? new Date(client.lastSeenAt).toLocaleString() : 'Not recorded'}</p>
          </article>;
        })}
      </div> : <p className="mt-3 text-sm text-slate-500">No client records yet. SkyLink will show clients here once a supported device supplies observations.</p>}
    </section>}
  </section>;
}
