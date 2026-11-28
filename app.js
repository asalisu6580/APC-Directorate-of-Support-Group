/* Hosted Directorate app. All records are read from and written to Supabase. */
(() => {
  const cfg = window.APP_CONFIG || {};
  const configured = Boolean(window.supabase && cfg.supabaseUrl && cfg.supabasePublishableKey && !cfg.supabaseUrl.includes('YOUR_PROJECT'));
  const db = configured ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabasePublishableKey) : null;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = { user: null, profile: null, departments: [], officers: [], page: 'dashboard', groupRows: [], publicIndexRows: [], recoveryMode: false };
  const roleLabels = { director: 'Director', deputy_director: 'Deputy Director', secretary: 'Secretary', vice_secretary: 'Vice Secretary', member: 'Directorate Member' };
  const roleSummaries = { director: 'Director view: Directorate-wide oversight, reports, records and task assignment.', deputy_director: 'Deputy Director view: supervise your department, review its work and assign follow-up.', secretary: 'Secretary view: coordinate records, meetings, reports and administrative follow-up.', vice_secretary: 'Vice Secretary view: support records, attendance and assigned administrative work.', member: 'Member view: see your assignments and submit updates for your department.' };
  const statusLabels = { pending_review: 'Pending review', verified: 'Verified', returned_for_update: 'Returned for update', not_started: 'Not started', in_progress: 'In progress', completed: 'Completed', needs_attention: 'Needs attention' };

  function setStatus(el, message, success = false) {
    if (!el) return;
    el.textContent = message || '';
    el.classList.toggle('success', success);
  }
  function escapeText(value) { return value == null || value === '' ? '—' : String(value); }
  function cell(row, value, tag = 'td') { const el = document.createElement(tag); el.textContent = escapeText(value); row.append(el); return el; }
  function makeTable(headers, rows) {
    const wrap = document.createElement('div'); wrap.className = 'table-wrap';
    const table = document.createElement('table'), thead = document.createElement('thead'), hr = document.createElement('tr'), tbody = document.createElement('tbody');
    headers.forEach(h => cell(hr, h, 'th')); thead.append(hr);
    if (!rows.length) { const tr = document.createElement('tr'), td = document.createElement('td'); td.colSpan = headers.length; td.className = 'empty-state'; td.textContent = 'No records yet.'; tr.append(td); tbody.append(tr); }
    else rows.forEach(row => tbody.append(row));
    table.append(thead, tbody); wrap.append(table); return wrap;
  }
  function badge(text, tone = '') { const span = document.createElement('span'); span.className = `badge ${tone}`.trim(); span.textContent = text; return span; }
  function showPublic() { $('#publicHeader').classList.remove('hidden'); $('#publicSite').classList.remove('hidden'); $('#loginView').classList.add('hidden'); $('#staffApp').classList.add('hidden'); $('#siteFooter').classList.remove('hidden'); window.scrollTo(0,0); }
  function showLogin() { $('#publicHeader').classList.add('hidden'); $('#publicSite').classList.add('hidden'); $('#loginView').classList.remove('hidden'); $('#staffApp').classList.add('hidden'); $('#siteFooter').classList.add('hidden'); window.scrollTo(0,0); if (!configured) setStatus($('#loginStatus'), 'Connect this site to its Supabase project before staff sign-in can be enabled.'); }
  function initials(name) { return (name || 'Staff').trim().split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase(); }

  async function enterWorkspace(user) {
    if (!user) { state.user = null; state.profile = null; $('#staffApp').classList.add('hidden'); showPublic(); return; }
    const { data, error } = await db.from('profiles').select('id,full_name,role,department_id,is_active').eq('id', user.id).maybeSingle();
    if (error || !data || !data.is_active) {
      await db.auth.signOut(); showLogin(); setStatus($('#loginStatus'), 'This account is not enabled for the staff portal. Contact the system administrator.'); return;
    }
    state.user = user; state.profile = data;
    $('#publicHeader').classList.add('hidden'); $('#publicSite').classList.add('hidden'); $('#loginView').classList.add('hidden'); $('#siteFooter').classList.add('hidden'); $('#staffApp').classList.remove('hidden'); window.scrollTo(0,0);
    $('#userName').textContent = data.full_name || user.email || 'Staff member';
    $('#greetingName').textContent = (data.full_name || 'team').split(' ')[0];
    $('#userRole').textContent = roleLabels[data.role] || 'Staff'; $('#userInitials').textContent = initials(data.full_name || user.email);
    $('#roleSummary').textContent = roleSummaries[data.role] || 'Your portal shows records and work available to your staff role.';
    $('#todayLabel').textContent = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(new Date());
    await loadBaseData();
    const groupDept = state.departments.find(d => d.name === 'Support Group Records and Administration');
    const canAccessGroups = ['director','secretary'].includes(data.role) || (groupDept && data.department_id === groupDept.id);
    $('#sideNav [data-page="groups"]').classList.toggle('hidden', !canAccessGroups);
    $('#leadershipNav').classList.toggle('hidden', data.role !== 'director');
    $('#page-tasks [data-open-form="task"]').classList.toggle('hidden', data.role === 'member');
    $('[data-goto="tasks"]').classList.toggle('hidden', data.role === 'member');
    $('#assignTaskAction').textContent = data.role === 'deputy_director' ? '＋ Assign department task' : '＋ Assign a task';
    $$('[data-goto="groups"]').forEach(button => button.classList.toggle('hidden', !canAccessGroups));
    await showPage('dashboard');
  }
  async function loadBaseData() {
    const [deptResult, officerResult] = await Promise.all([
      db.from('departments').select('id,name,description').order('name'),
      db.from('profiles').select('id,full_name,role,department_id,is_active').eq('is_active', true).order('full_name')
    ]);
    state.departments = deptResult.data || [];
    state.officers = officerResult.data || [];
    if (deptResult.error) console.error('Departments:', deptResult.error.message);
    if (officerResult.error) console.error('Officer directory:', officerResult.error.message);
  }
  async function signIn(event) {
    event.preventDefault(); if (!configured) return setStatus($('#loginStatus'), 'The Supabase connection has not been configured yet.');
    const form = event.currentTarget, submit = form.querySelector('button[type=submit]'); submit.disabled = true; setStatus($('#loginStatus'), 'Signing in…');
    const { data, error } = await db.auth.signInWithPassword({ email: $('#email').value.trim(), password: $('#password').value });
    submit.disabled = false;
    if (error) return setStatus($('#loginStatus'), error.message);
    form.reset(); setStatus($('#loginStatus'), 'Signed in. Loading your workspace…', true); await enterWorkspace(data.user);
  }
  async function updatePassword(event) {
    event.preventDefault(); const button = event.currentTarget.querySelector('button[type=submit]'); button.disabled = true; setStatus($('#recoveryStatus'),'Updating password…');
    const { error } = await db.auth.updateUser({ password: $('#newPassword').value }); button.disabled = false;
    if (error) return setStatus($('#recoveryStatus'),error.message);
    event.currentTarget.reset(); state.recoveryMode = false; $('#recoveryForm').classList.add('hidden'); $('#loginForm').classList.remove('hidden'); $('#resetPassword').classList.remove('hidden');
    setStatus($('#loginStatus'),'Password updated. You can now sign in.',true); await enterWorkspace((await db.auth.getUser()).data.user);
  }
  async function resetPassword() {
    if (!configured) return setStatus($('#loginStatus'), 'The Supabase connection has not been configured yet.');
    const email = $('#email').value.trim(); if (!email) return setStatus($('#loginStatus'), 'Enter your official email first.');
    const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
    setStatus($('#loginStatus'), error ? error.message : 'If the account is registered, a password reset email has been sent.', !error);
  }
  async function showPage(id) {
    state.page = id; $$('.app-page').forEach(p => p.classList.toggle('active', p.id === `page-${id}`));
    $$('#sideNav button').forEach(b => b.classList.toggle('active', b.dataset.page === id));
    const labels = { dashboard: 'Administrative overview', officers: 'Staff directory', departments: 'Department structure', groups: 'Group registry', tasks: 'Assignments and follow-up', reports: 'Department updates', meetings: 'Governance records', documents: 'Private records', leadership: 'Leadership profiles' };
    $('#pageSubtitle').textContent = labels[id] || '';
    const loaders = { dashboard: loadDashboard, officers: loadOfficers, departments: loadDepartments, groups: loadGroups, tasks: loadTasks, reports: loadReports, meetings: loadMeetings, documents: loadDocuments, leadership: loadLeadershipAdmin };
    if (loaders[id]) await loaders[id]();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  async function countRows(table, filters = []) {
    let query = db.from(table).select('*', { count: 'exact', head: true }); filters.forEach(([key, op, val]) => { query = query[op](key, val); });
    const { count, error } = await query; if (error) console.error(table, error.message); return count || 0;
  }
  async function loadDashboard() {
    const [attentionCount, inProgressCount, officerCount, reportCount, meetingCount, groupCount] = await Promise.all([
      countRows('tasks', [['status', 'eq', 'needs_attention']]), countRows('tasks', [['status', 'eq', 'in_progress']]),
      countRows('profiles', [['is_active', 'eq', true]]), countRows('reports'), countRows('meetings'), countRows('support_groups')
    ]);
    const cards = [['Needs attention', attentionCount, 'Tasks requiring follow-up'], ['In progress', inProgressCount, 'Current assignments'], ['Active officers', officerCount, 'Directorate staff accounts'], ['Reports submitted', reportCount, 'Department updates']];
    const grid = $('#dashboardStats'); grid.innerHTML = '';
    cards.forEach(([label, value, note]) => { const card = document.createElement('article'); card.className = 'stat-card'; const l = document.createElement('div'); l.className = 'stat-label'; l.textContent = label; const v = document.createElement('div'); v.className = 'stat-value'; v.textContent = value; const n = document.createElement('div'); n.className = 'stat-note'; n.textContent = note; card.append(l, v, n); grid.append(card); });
    $('#groupAnalytics').classList.toggle('hidden',state.profile?.role!=='director');
    if(state.profile?.role==='director') await loadGroupAnalytics();
    const chart = $('#taskStatusChart'); chart.innerHTML = '';
    const { data: taskStatuses, error: chartError } = await db.from('tasks').select('status');
    if (chartError) { chart.innerHTML = '<p class="empty-state">Task analytics are unavailable for this account.</p>'; }
    else {
      const chartValues = [['Not started','not_started'],['In progress','in_progress'],['Completed','completed'],['Needs attention','needs_attention']].map(([label,key]) => [label,(taskStatuses || []).filter(t => t.status === key).length]);
      const max = Math.max(1, ...chartValues.map(([,value]) => value));
      chartValues.forEach(([label,value], index) => { const row=document.createElement('div'); row.className='bar-row'; const name=document.createElement('span'); name.className='bar-label'; name.textContent=label; const track=document.createElement('div'); track.className='bar-track'; track.setAttribute('aria-hidden','true'); const bar=document.createElement('div'); bar.className=`bar-fill bar-${index}`; bar.style.width=`${value ? Math.max(5, value/max*100) : 0}%`; track.append(bar); const count=document.createElement('strong'); count.className='bar-count'; count.textContent=String(value); row.append(name,track,count); chart.append(row); });
    }
    const [taskRes, groupRes] = await Promise.all([
      db.from('tasks').select('id,title,due_date,status').in('status', ['needs_attention','in_progress']).order('due_date', { ascending: true }).limit(5),
      db.from('support_groups').select('id,registration_number,official_name,lga,status').eq('status', 'pending_review').order('created_at').limit(5)
    ]);
    const list = $('#attentionList'); list.innerHTML = '';
    const items = [...(taskRes.data || []).map(x => ({ title: x.title, detail: `Task · ${statusLabels[x.status] || x.status}${x.due_date ? ` · due ${x.due_date}` : ''}` })), ...(groupRes.data || []).map(x => ({ title: x.official_name, detail: `${x.registration_number || 'Group'} · ${x.lga} · Pending review` }))];
    if (!items.length) { const p = document.createElement('p'); p.className = 'empty-state'; p.textContent = 'Nothing is currently flagged for attention.'; list.append(p); }
    items.forEach(x => { const row = document.createElement('div'); row.className = 'record-item'; const text = document.createElement('div'), strong = document.createElement('strong'), p = document.createElement('p'); strong.textContent = x.title; p.textContent = x.detail; text.append(strong, p); row.append(text); list.append(row); });
  }
  function renderAnalyticsBars(container, rows, colors = true) {
    container.innerHTML=''; if(!rows.length){container.innerHTML='<p class="empty-state">No support-group records yet.</p>';return;}
    const max=Math.max(1,...rows.map(([,value])=>value)); rows.forEach(([label,value],i)=>{const row=document.createElement('div');row.className='bar-row';const name=document.createElement('span');name.className='bar-label';name.textContent=label;const track=document.createElement('div');track.className='bar-track';const bar=document.createElement('div');bar.className=`bar-fill ${colors?'bar-'+(i%4):''}`;bar.style.width=`${value?Math.max(5,value/max*100):0}%`;track.append(bar);const count=document.createElement('strong');count.className='bar-count';count.textContent=String(value);row.append(name,track,count);container.append(row);});
  }
  async function loadGroupAnalytics(){
    const groupResult=await db.from('support_groups').select('id,status,state,reported_membership,official_name,registration_number,reviewed_at,created_at');
    if(groupResult.error){$('#groupAnalyticsStats').innerHTML='<p class="empty-state">Group analytics are unavailable.</p>';return;}
    const rows=groupResult.data||[],coverageResult=rows.length?await db.from('support_group_coverage').select('support_group_id,coverage_level,state,lga').in('support_group_id',rows.map(g=>g.id)):{data:[],error:null};
    if(coverageResult.error){$('#groupAnalyticsStats').innerHTML='<p class="empty-state">Run the group location and coverage migration to enable coverage analytics.</p>';return;}
    const coverageByGroup=new Map();(coverageResult.data||[]).forEach(row=>{const list=coverageByGroup.get(row.support_group_id)||[];list.push(row);coverageByGroup.set(row.support_group_id,list);});
    const lgaNames=['Birnin Gwari','Chikun','Giwa','Igabi','Ikara','Jaba','Jema’a','Kachia','Kaduna North','Kaduna South','Kagarko','Kajuru','Kaura','Kauru','Kubau','Kudan','Lere','Makarfi','Sabon Gari','Sanga','Soba','Zangon Kataf','Zaria'];
    const lgaCounts=new Map();rows.forEach(g=>{const coverage=coverageByGroup.get(g.id)||[];if(coverage.some(c=>c.coverage_level==='statewide')){lgaNames.forEach(lga=>lgaCounts.set(lga,(lgaCounts.get(lga)||0)+1));return;}new Set(coverage.filter(c=>c.coverage_level==='lga').map(c=>c.lga).filter(Boolean)).forEach(lga=>lgaCounts.set(lga,(lgaCounts.get(lga)||0)+1));});
    const lgaSet=new Set(lgaCounts.keys()),estimatedMembers=rows.reduce((sum,g)=>sum+(Number(g.reported_membership)||0),0),verifiedCount=rows.filter(g=>g.status==='verified').length,stats=[['Registered groups',rows.length],['Verified',verifiedCount],['Awaiting review',rows.filter(g=>g.status==='pending_review').length],['LGAs reached',`${lgaSet.size} / 23`],['LGA reach rate',`${Math.round(lgaSet.size/23*100)}%`],['Estimated members',estimatedMembers.toLocaleString('en-NG')]];
    const host=$('#groupAnalyticsStats');host.innerHTML='';stats.forEach(([label,value])=>{const card=document.createElement('article');card.className='stat-card';const title=document.createElement('div');title.className='stat-label';title.textContent=label;const count=document.createElement('div');count.className='stat-value';count.textContent=String(value);card.append(title,count);host.append(card);});
    const statusLabels=[['Pending review','pending_review'],['Verified','verified'],['Returned for update','returned_for_update']].map(([label,key])=>[label,rows.filter(g=>g.status===key).length]);
    renderAnalyticsBars($('#groupStatusChart'),statusLabels);renderLgaPie([...lgaCounts.entries()]);
    const total=rows.length,pending=rows.filter(g=>g.status==='pending_review').length,coverage=lgaCounts.size,top=[...lgaCounts.entries()].sort((a,b)=>b[1]-a[1])[0];
    const insights=[['Geographic coverage',`${coverage} of 23 LGAs`],['Largest concentration',top?`${top[0]} · ${top[1]} group${top[1]===1?'':'s'}`:'No groups registered'],['Awaiting review',`${total?Math.round(pending/total*100):0}% of registered groups`]];
    const insightHost=$('#groupInsights');insightHost.innerHTML='';insights.forEach(([label,value])=>{const card=document.createElement('article');card.className='insight-card';const h=document.createElement('span'),p=document.createElement('strong');h.textContent=label;p.textContent=value;card.append(h,p);insightHost.append(card);});
    const certHost=$('#verifiedCertificateList');certHost.innerHTML='';const verified=rows.filter(g=>g.status==='verified').slice(0,5);if(!verified.length){certHost.innerHTML='<p class="empty-state">No verified groups yet. Certificates become available after verification.</p>';}verified.forEach(g=>{const row=document.createElement('div');row.className='verified-certificate-row';const info=document.createElement('div'),name=document.createElement('strong'),meta=document.createElement('span'),button=document.createElement('button');name.textContent=g.official_name;meta.textContent=`${g.registration_number||'No reference'} · ${g.lga}`;button.type='button';button.className='certificate-action';button.textContent='Generate certificate';button.addEventListener('click',()=>generateGroupCertificate(g));info.append(name,meta);row.append(info,button);certHost.append(row);});
  }
  function renderLgaPie(entries){const pie=$('#groupLgaPie'),legend=$('#groupLgaLegend');pie.style.background='';legend.innerHTML='';if(!entries.length){pie.classList.add('hidden');legend.innerHTML='<p class="empty-state">No support-group records yet.</p>';return;}pie.classList.remove('hidden');const sorted=entries.sort((a,b)=>b[1]-a[1]),total=sorted.reduce((sum,[,count])=>sum+count,0),palette=['#08713b','#258fb5','#bb3039','#d6a84b','#5974a5','#57a58b','#a36e9c','#778899'];let current=0;const stops=sorted.map(([,count],i)=>{const from=current;current+=count/total*100;return `${palette[i%palette.length]} ${from}% ${current}%`;});pie.style.background=`conic-gradient(${stops.join(',')})`;sorted.forEach(([lga,count],i)=>{const row=document.createElement('div');row.className='pie-legend-item';const swatch=document.createElement('span');swatch.style.background=palette[i%palette.length];const name=document.createElement('span');name.textContent=lga;const value=document.createElement('strong');value.textContent=`${count} · ${Math.round(count/total*100)}%`;row.append(swatch,name,value);legend.append(row);});}
  async function loadOfficers() {
    const box = $('#officerList'); box.innerHTML = '';
    if (!state.officers.length) { box.innerHTML = '<p class="empty-state">No active staff accounts have been added yet.</p>'; return; }
    const rows = state.officers.map(o => { const tr = document.createElement('tr'); cell(tr, o.full_name || 'Name not set'); cell(tr, roleLabels[o.role] || o.role); const dept = state.departments.find(d => d.id === o.department_id); cell(tr, dept ? dept.name : 'Not assigned'); cell(tr, o.is_active ? 'Active' : 'Inactive'); return tr; });
    box.append(makeTable(['Name','Office / role','Department','Account status'], rows));
  }
  async function loadDepartments() {
    const box = $('#departmentList'); box.innerHTML = '';
    if (!state.departments.length) { box.innerHTML = '<p class="empty-state">Department records are not configured.</p>'; return; }
    state.departments.forEach((d, i) => { const card = document.createElement('article'); card.className = 'public-card'; const n = document.createElement('span'); n.className = 'number'; n.textContent = String(i + 1).padStart(2, '0'); const h = document.createElement('h3'); h.textContent = d.name; const p = document.createElement('p'); p.textContent = d.description || 'Mandate pending approval.'; card.append(n, h, p); box.append(card); });
  }
  function fillDepartments(select, first = 'Select department') {
    const placeholder = document.createElement('option'); placeholder.value = ''; placeholder.textContent = first; select.append(placeholder);
    state.departments.forEach(d => { const o = document.createElement('option'); o.value = d.id; o.textContent = d.name; select.append(o); });
  }
  function renderGroups(rows) {
    state.groupRows = rows; const list = $('#groupList'); list.innerHTML = '';
    const stats = $('#groupStats'); stats.innerHTML = '';
    const counts = [['Total groups', rows.length], ['Pending review', rows.filter(x => x.status === 'pending_review').length], ['Verified', rows.filter(x => x.status === 'verified').length]];
    counts.forEach(([label, value]) => { const c = document.createElement('article'); c.className = 'stat-card'; const l = document.createElement('div'); l.className = 'stat-label'; l.textContent = label; const v = document.createElement('div'); v.className = 'stat-value'; v.textContent = value; c.append(l, v); stats.append(c); });
    const visible = filterGroups(rows); const tableRows = visible.map(g => {
      const tr = document.createElement('tr'); cell(tr, g.registration_number); cell(tr, g.official_name); cell(tr, g.lga); cell(tr, groupCoverageLabel(g)); cell(tr, mainGroupAddress(g)); cell(tr, g.representative_name); cell(tr, g.reported_membership ?? 'Not supplied'); cell(tr, g.verified_membership ?? '—');
      const statusCell = document.createElement('td'); statusCell.append(badge(statusLabels[g.status] || g.status, g.status === 'verified' ? 'green' : g.status === 'returned_for_update' ? 'gold' : '')); tr.append(statusCell);
      const action = document.createElement('td');
      if (['director','secretary'].includes(state.profile.role)) { const select = document.createElement('select'); select.className = 'inline-select'; ['pending_review','verified','returned_for_update'].forEach(s => { const o = document.createElement('option'); o.value = s; o.textContent = statusLabels[s]; o.selected = s === g.status; select.append(o); }); select.addEventListener('change', () => updateGroupStatus(g.id, select.value)); action.append(select); }
      if(state.profile.role==='director'){
        const indexStatus=document.createElement('span');indexStatus.className='public-index-status';
        if(!g.public_index_opt_in)indexStatus.textContent='Public listing permission not given';
        else if(g.status!=='verified')indexStatus.textContent='Verify group before publishing';
        else{indexStatus.textContent=g.public_index_approved?'Included in public index':'Eligible for public index';const publish=document.createElement('button');publish.type='button';publish.className=g.public_index_approved?'text-action':'certificate-action';publish.textContent=g.public_index_approved?'Remove from index':'Publish to index';publish.addEventListener('click',()=>updateGroupPublicApproval(g,!g.public_index_approved));action.append(indexStatus,publish);}
        if(!g.public_index_opt_in||g.status!=='verified')action.append(indexStatus);
      }
      if(['director','secretary'].includes(state.profile.role)||g.created_by===state.user.id){const coverageButton=document.createElement('button');coverageButton.type='button';coverageButton.className='text-action';coverageButton.textContent='Edit coverage';coverageButton.addEventListener('click',()=>openGroupCoverageEditor(g));action.append(coverageButton);}
      if(g.status==='verified'){const cert=document.createElement('button');cert.type='button';cert.className='certificate-action';cert.textContent='Certificate';cert.title=`Generate certificate for ${g.official_name}`;cert.addEventListener('click',()=>generateGroupCertificate(g));action.append(cert);}
      if(!action.childElementCount)action.textContent='—';tr.append(action);return tr;
    });
    list.append(makeTable(['Group ID','Group name','Office LGA','Operating coverage','Main address','Authorised representative','Reported size','Verified size','Status','Review / public index'], tableRows));
  }
  function groupCoverageLabel(group) {
    const rows=group.support_group_coverage||[];
    if(rows.some(row=>row.coverage_level==='statewide')) return `${rows.find(row=>row.coverage_level==='statewide')?.state||'Kaduna'} statewide`;
    const lgas=[...new Set(rows.filter(row=>row.coverage_level==='lga').map(row=>row.lga).filter(Boolean))];
    return lgas.length?lgas.join(', '):'Coverage not recorded';
  }
  function mainGroupAddress(group) {
    const primary=(group.support_group_locations||[]).find(location=>location.is_primary)||group.support_group_locations?.[0];
    return primary?.address_line||primary?.landmark||group.description||'Address not recorded';
  }
  function filterGroups(rows) {
    const q = ($('#groupSearch')?.value || '').trim().toLowerCase(), status = $('#groupStatusFilter')?.value || '';
    return rows.filter(g => (!status || g.status === status) && (!q || [g.registration_number,g.official_name,g.lga,g.representative_name,groupCoverageLabel(g),mainGroupAddress(g)].join(' ').toLowerCase().includes(q)));
  }
  function exportGroups() {
    const rows = filterGroups(state.groupRows);
    if (!rows.length) return alert('No matching group records to export.');
    const columns = ['registration_number','official_name','category','state','lga','ward','office_address','operating_coverage','representative_name','representative_role','other_executives','official_contact','reported_membership','verified_membership','status','created_at'];
    const quote = value => '"' + String(value ?? '').replaceAll('"','""') + '"';
    const csv = [columns.join(','), ...rows.map(row => columns.map(key => quote(key==='office_address'?mainGroupAddress(row):key==='operating_coverage'?groupCoverageLabel(row):row[key])).join(','))].join('\r\n');
    const link = document.createElement('a'); const url = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}));
    link.href = url; link.download = 'support_group_registry.csv'; link.click(); URL.revokeObjectURL(url);
  }
  async function loadGroups() {
    const { data, error } = await db.from('support_groups').select('*').order('created_at', { ascending: false });
    if (error) { $('#groupList').textContent = error.message; return; }
    const rows=data||[];
    if(rows.length){
      const ids=rows.map(group=>group.id);
      const [locationResult,coverageResult]=await Promise.all([
        db.from('support_group_locations').select('support_group_id,location_type,address_line,landmark,is_primary').in('support_group_id',ids),
        db.from('support_group_coverage').select('support_group_id,coverage_level,state,lga').in('support_group_id',ids)
      ]);
      if(locationResult.error||coverageResult.error){$('#groupList').textContent='Group location tables are not ready. Apply the group location and coverage migration, then reload this page.';return;}
      const locations=new Map(),coverage=new Map();
      (locationResult.data||[]).forEach(item=>{const list=locations.get(item.support_group_id)||[];list.push(item);locations.set(item.support_group_id,list);});
      (coverageResult.data||[]).forEach(item=>{const list=coverage.get(item.support_group_id)||[];list.push(item);coverage.set(item.support_group_id,list);});
      rows.forEach(group=>{group.support_group_locations=locations.get(group.id)||[];group.support_group_coverage=coverage.get(group.id)||[];});
    }
    renderGroups(rows);
  }
  async function updateGroupStatus(id, status) {
    const { error } = await db.from('support_groups').update({ status, reviewed_by: state.user.id, reviewed_at: new Date().toISOString() }).eq('id', id);
    if (error) { alert(error.message); return; } await loadGroups(); await loadDashboard(); await loadPublicStrength();
  }
  async function updateGroupPublicApproval(group,approved){
    if(approved&&!window.confirm(`Publish ${group.official_name} and its LGA coverage score in the public Strength Index? Representative details, contact information and addresses will stay private.`))return;
    const {error}=await db.from('support_groups').update({public_index_approved:approved}).eq('id',group.id);
    if(error){alert(error.message);return;}await loadGroups();await loadPublicStrength();
  }
  function generateGroupCertificate(group){
    const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const issued=group.reviewed_at?new Date(group.reviewed_at):new Date();const date=new Intl.DateTimeFormat('en-NG',{day:'numeric',month:'long',year:'numeric'}).format(issued);const logo=new URL('assets/directorate-logo.jpg',window.location.href).href;const doc=window.open('','_blank');if(!doc)return alert('Allow pop-ups for this site to generate the certificate.');
    doc.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Certificate - ${esc(group.registration_number)}</title><style>@page{size:A4 landscape;margin:0}*{box-sizing:border-box}html,body{margin:0;width:297mm;height:210mm;font-family:Georgia,'Times New Roman',serif;color:#142b43}body{padding:13mm;background:#f5f7f3}.sheet{height:184mm;border:2px solid #08713b;padding:5mm;background:#fff}.inner{position:relative;height:100%;border:1px solid #c9a84d;padding:13mm 18mm;text-align:center;overflow:hidden}.inner:before,.inner:after{content:'';position:absolute;width:65mm;height:65mm;border:1px solid #08713b22;border-radius:50%;left:-34mm;top:-34mm}.inner:after{left:auto;top:auto;right:-34mm;bottom:-34mm}.logo{width:27mm;height:27mm;object-fit:contain;border-radius:50%;display:block;margin:0 auto 3mm}.eyebrow{font:700 9pt Arial,sans-serif;letter-spacing:3px;color:#08713b;text-transform:uppercase;margin:0 0 2mm}.title{font-size:29pt;letter-spacing:2px;text-transform:uppercase;margin:1mm 0 2mm;color:#102a43}.rule{height:1px;background:#c9a84d;width:55%;margin:4mm auto}.intro{font:12pt Arial,sans-serif;color:#536273;margin:4mm 0}.group{font-size:25pt;font-weight:700;color:#08713b;margin:4mm 0}.statement{font:12pt Arial,sans-serif;line-height:1.6;margin:3mm auto;max-width:230mm}.location{font:700 12pt Arial,sans-serif;margin:3mm 0}.meta{display:flex;justify-content:center;gap:25mm;margin:5mm 0;font:10pt Arial,sans-serif}.meta strong{display:block;color:#102a43;font-size:12pt;margin-top:1mm}.footer{display:flex;justify-content:space-between;align-items:end;margin-top:10mm;font:9pt Arial,sans-serif}.sign{width:62mm;border-top:1px solid #687987;padding-top:2mm}.seal{font:700 8pt Arial,sans-serif;color:#08713b;border:1px solid #08713b;border-radius:50%;width:23mm;height:23mm;display:grid;place-items:center;transform:rotate(-12deg)}.print{position:fixed;right:12px;top:12px;border:0;border-radius:8px;background:#08713b;color:#fff;padding:10px 15px;font:700 14px Arial;cursor:pointer}@media print{.print{display:none}html,body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body><button class="print" onclick="window.print()">Print / Save as PDF</button><main class="sheet"><div class="inner"><img class="logo" src="${esc(logo)}" alt="Directorate logo"><p class="eyebrow">Support Group Coordination Directorate · Kaduna State</p><h1 class="title">Certificate of Verification</h1><div class="rule"></div><p class="intro">This is to certify that the support group</p><p class="group">${esc(group.official_name)}</p><p class="statement">has been reviewed and verified in the Directorate’s official support-group registry.</p><p class="location">${esc(group.ward||'')} ${group.ward?'·':''} ${esc(group.lga)}, ${esc(group.state||'Kaduna')} State</p><div class="meta"><div>Registration reference<strong>${esc(group.registration_number||'Pending')}</strong></div><div>Date verified<strong>${esc(date)}</strong></div></div><div class="rule"></div><p class="statement">This certificate confirms registry verification only and should be presented with the registration reference for official enquiries.</p><div class="footer"><div class="sign">Authorised Directorate Officer</div><div class="seal">VERIFIED<br>RECORD</div><div class="sign">Directorate Secretariat</div></div></div></main></body></html>`);doc.document.close();setTimeout(()=>{try{doc.focus();doc.print();}catch{}},600);
  }
  function taskRows(data) {
    return data.map(t => { const tr = document.createElement('tr'); cell(tr, t.title); const dept = state.departments.find(d => d.id === t.department_id); cell(tr, dept?.name || '—'); const who = state.officers.find(o => o.id === t.assigned_to); cell(tr, who?.full_name || 'Unassigned'); cell(tr, t.due_date || '—'); const td = document.createElement('td');
      const canEdit = t.assigned_to === state.user.id || ['director','secretary'].includes(state.profile.role);
      if (canEdit) { const s = document.createElement('select'); s.className = 'inline-select'; ['not_started','in_progress','completed','needs_attention'].forEach(v => { const o = document.createElement('option'); o.value = v; o.textContent = statusLabels[v]; o.selected = v === t.status; s.append(o); }); s.addEventListener('change', async () => { const { error } = await db.from('tasks').update({ status: s.value }).eq('id', t.id); if (error) alert(error.message); }); td.append(s); }
      else td.append(badge(statusLabels[t.status] || t.status)); tr.append(td); return tr; });
  }
  async function loadTasks() {
    const { data, error } = await db.from('tasks').select('id,title,department_id,assigned_to,due_date,status').order('due_date', { ascending: true, nullsFirst: false });
    const box = $('#taskList'); box.innerHTML = ''; if (error) { box.textContent = error.message; return; } box.append(makeTable(['Task','Department','Assigned to','Due date','Status'], taskRows(data || [])));
  }
  async function loadReports() {
    const { data, error } = await db.from('reports').select('id,title,department_id,reporting_period,summary,attention_items,submitted_by,created_at').order('created_at', { ascending: false });
    const box = $('#reportList'); box.innerHTML = ''; if (error) { box.textContent = error.message; return; }
    (data || []).forEach(r => { const item = document.createElement('article'); item.className = 'record-item'; const left = document.createElement('div'), h = document.createElement('strong'), p = document.createElement('p'), meta = document.createElement('div'); h.textContent = r.title; const dept = state.departments.find(d => d.id === r.department_id); p.textContent = `${dept?.name || 'General'} · ${r.reporting_period || 'Unspecified period'}\n${r.summary || 'No summary'}${r.attention_items ? `\nNeeds attention: ${r.attention_items}` : ''}`; meta.className = 'record-meta'; meta.textContent = new Date(r.created_at).toLocaleDateString(); left.append(h,p); item.append(left,meta); box.append(item); });
    if (!data?.length) box.innerHTML = '<p class="empty-state">No reports submitted yet.</p>';
  }
  async function loadMeetings() {
    const { data, error } = await db.from('meetings').select('id,title,meeting_date,minutes,decisions,action_points,created_at').order('meeting_date', { ascending: false, nullsFirst: false });
    const box = $('#meetingList'); box.innerHTML = ''; if (error) { box.textContent = error.message; return; }
    (data || []).forEach(m => { const item = document.createElement('article'); item.className = 'record-item'; const left = document.createElement('div'), h = document.createElement('strong'), p = document.createElement('p'), meta = document.createElement('div'); h.textContent = m.title; p.textContent = `${m.meeting_date ? new Date(m.meeting_date).toLocaleString() : 'Date not set'}\n${m.decisions || m.minutes || 'No minutes or decision summary yet.'}${m.action_points ? `\nAction points: ${m.action_points}` : ''}`; meta.className = 'record-meta'; meta.textContent = 'Meeting'; left.append(h,p); item.append(left,meta); box.append(item); });
    if (!data?.length) box.innerHTML = '<p class="empty-state">No meetings recorded yet.</p>';
  }
  async function loadDocuments() {
    const { data, error } = await db.from('documents').select('id,title,category,storage_path,created_at').order('created_at', { ascending: false });
    const box = $('#documentList'); box.innerHTML = ''; if (error) { box.textContent = error.message; return; }
    (data || []).forEach(d => { const item = document.createElement('article'); item.className = 'record-item'; const left = document.createElement('div'), h = document.createElement('strong'), p = document.createElement('p'), link = document.createElement('button'); h.textContent = d.title; p.textContent = `${d.category} · ${new Date(d.created_at).toLocaleDateString()}`; link.type='button'; link.className='text-action'; link.textContent='Open file'; link.addEventListener('click', async () => { const { data: urlData, error: urlError } = await db.storage.from('official-documents').createSignedUrl(d.storage_path, 90); if (urlError) return alert(urlError.message); window.open(urlData.signedUrl, '_blank', 'noopener'); }); left.append(h,p); item.append(left,link); box.append(item); });
    if (!data?.length) box.innerHTML = '<p class="empty-state">No documents have been uploaded yet.</p>';
  }
  const field = (name, label, type = 'text', options = {}) => ({ name, label, type, ...options });
  const formDefs = {
    group: { title: 'Register support group', table: 'support_groups', fields: [field('official_name','Registered or commonly used group name','text',{required:true,section:'Group details'}),field('category','Group type','group_category',{required:true}),field('lga','Office LGA','lga',{required:true,section:'Office location'}),field('office_address','Office / regular meeting address or landmark','textarea',{required:true,full:true}),field('representative_name','Primary representative full name','text',{required:true,section:'Contact person'}),field('representative_role','Representative role in the group','text',{required:true}),field('official_contact','Phone number','tel',{required:true}),field('reported_membership','Estimated number of members','number',{optional:true}),field('established_on','Year/date established','date',{optional:true}),field('other_executives','Other group leaders (names and roles)','textarea',{optional:true,section:'Group size and additional details',full:true}),field('representative_informed','Has the representative been told how these details will be used?','consent',{required:true,section:'Consent'}),field('public_index_opt_in','May the group name and approved LGA coverage score appear in the public Strength Index?','consent',{required:true,section:'Public index permission'})] },
    task: { title: 'Assign task', table: 'tasks', fields: [field('title','Task title','text',{required:true}),field('description','Description','textarea',{full:true}),field('department_id','Department','department',{required:true}),field('assigned_to','Assign to','officer',{required:true}),field('due_date','Due date','date'),field('status','Status','task_status')] },
    report: { title: 'Submit departmental report', table: 'reports', fields: [field('title','Report title','text',{required:true}),field('department_id','Department','department'),field('reporting_period','Reporting period'),field('summary','Progress update','textarea',{full:true}),field('attention_items','Items needing attention','textarea',{full:true})] },
    meeting: { title: 'Record meeting', table: 'meetings', fields: [field('title','Meeting title','text',{required:true}),field('meeting_date','Date and time','datetime-local'),field('minutes','Minutes / summary','textarea',{full:true}),field('decisions','Decisions','textarea',{full:true}),field('action_points','Action points','textarea',{full:true})] }
  };
  function createInput(spec) {
    const label = document.createElement('label');if(spec.optional){const row=document.createElement('span'),name=document.createElement('span'),hint=document.createElement('small');row.className='field-label-row';name.textContent=spec.label;hint.textContent='Optional';row.append(name,hint);label.append(row);}else label.append(document.createTextNode(spec.label));if (spec.full) label.classList.add('full');
    let input;
    if (spec.type === 'textarea') input = document.createElement('textarea');
    else if (['department','officer','task_status','consent','lga','group_category','state'].includes(spec.type)) { input = document.createElement('select'); const first = document.createElement('option'); first.value=''; first.textContent= spec.type === 'task_status' ? 'Not started' : spec.type === 'department' ? 'Select department' : spec.type === 'consent' ? 'Choose yes or no' : spec.type === 'lga' ? 'Select local government' : spec.type === 'group_category' ? 'Select group type' : spec.type === 'state' ? 'Select state' : 'Select staff member'; input.append(first);
      const lgas = ['Birnin Gwari','Chikun','Giwa','Igabi','Ikara','Jaba','Jema’a','Kachia','Kaduna North','Kaduna South','Kagarko','Kajuru','Kaura','Kauru','Kubau','Kudan','Lere','Makarfi','Sabon Gari','Sanga','Soba','Zangon Kataf','Zaria'];
      const values = spec.type === 'department' ? state.departments.map(d => [d.id,d.name]) : spec.type === 'officer' ? state.officers.map(o => [o.id,o.full_name || 'Name not set']) : spec.type === 'consent' ? [['true','Yes, informed'],['false','No']] : spec.type === 'lga' ? lgas.map(x=>[x,x]) : spec.type === 'state' ? [['Kaduna','Kaduna'],['Other','Other']] : spec.type === 'group_category' ? [['community','Community'],['women','Women'],['youth','Youth'],['professional','Professional'],['faith_based','Faith based'],['disability_inclusion','Disability inclusion'],['other','Other']] : [['not_started','Not started'],['in_progress','In progress'],['completed','Completed'],['needs_attention','Needs attention']]; values.forEach(([v,t])=>{const o=document.createElement('option');o.value=v;o.textContent=t;input.append(o);});
      if(spec.type==='state') input.addEventListener('change',()=>{const lga=$('#formFields [name="lga"]');if(!lga)return;const label=lga.closest('label');if(input.value==='Kaduna'){const replacement=createInput(field('lga','LGA','lga',{required:true}));label.replaceWith(replacement);}else{const replacement=createInput(field('lga','LGA','text',{required:true}));label.replaceWith(replacement);}});
    } else { input = document.createElement('input'); input.type = spec.type; }
    input.name = spec.name; if (spec.required) input.required = true; if (spec.value) input.value = spec.value; if (spec.type === 'number') { input.min='0'; input.step='1'; } label.append(input); return label;
  }
  function openForm(type) {
    const def = formDefs[type]; if (!def) return;
    $('#recordForm').dataset.type = type; $('#dialogTitle').textContent = def.title; $('#dialogStatus').textContent='';
    const fields = $('#formFields'); fields.innerHTML='';
    if (type === 'group') { const notice = document.createElement('div'),title=document.createElement('strong'),copy=document.createElement('span');notice.className='form-intro full';title.textContent='Quick registration';copy.textContent='Enter the group’s main location, service area and contact person. Optional questions are marked.';notice.append(title,copy);fields.append(notice); }
    let activeSection='',coverageAdded=false,step=0; def.fields.forEach(f=>{if(f.section && type==='group' && f.section!==activeSection){if(f.section==='Contact person'&&!coverageAdded){fields.append(createCoverageFields());coverageAdded=true;}activeSection=f.section;step++;const heading=document.createElement('div');heading.className='form-section-heading full';const number=document.createElement('span');number.className='form-step';number.textContent=String(step).padStart(2,'0');const title=document.createElement('h3');title.textContent=activeSection;heading.append(number,title);fields.append(heading);}fields.append(createInput(f));}); $('#recordDialog').showModal();
  }
  function createCoverageFields(existing=[]) {
    const wrap=document.createElement('div');wrap.className='coverage-controls full';
    const header=document.createElement('div');header.className='coverage-heading';const heading=document.createElement('h3');heading.textContent='Service coverage';const hint=document.createElement('p');hint.textContent='Choose statewide coverage or select each LGA the group works in.';header.append(heading,hint);
    const label=document.createElement('label');label.textContent='Where does the group work?';
    const select=document.createElement('select');select.name='coverage_scope';select.required=true;
    [['','Choose coverage'],['statewide','All Kaduna State'],['selected_lgas','Selected local government areas']].forEach(([value,text])=>{const option=document.createElement('option');option.value=value;option.textContent=text;select.append(option);});label.append(select);
    const list=document.createElement('div');list.className='coverage-lga-list hidden';list.setAttribute('role','group');list.setAttribute('aria-label','Select LGAs served');
    const lgas=['Birnin Gwari','Chikun','Giwa','Igabi','Ikara','Jaba','Jema’a','Kachia','Kaduna North','Kaduna South','Kagarko','Kajuru','Kaura','Kauru','Kubau','Kudan','Lere','Makarfi','Sabon Gari','Sanga','Soba','Zangon Kataf','Zaria'];
    lgas.forEach(lga=>{const item=document.createElement('label');item.className='coverage-lga-option';const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.name='coverage_lga';checkbox.value=lga;const text=document.createElement('span');text.textContent=lga;item.append(checkbox,text);list.append(item);});
    if(existing.some(row=>row.coverage_level==='statewide'))select.value='statewide';
    else if(existing.some(row=>row.coverage_level==='lga'))select.value='selected_lgas';
    const selected=new Set(existing.filter(row=>row.coverage_level==='lga').map(row=>row.lga));
    list.querySelectorAll('input[name="coverage_lga"]').forEach(input=>input.checked=selected.has(input.value));
    list.classList.toggle('hidden',select.value!=='selected_lgas');
    select.addEventListener('change',()=>list.classList.toggle('hidden',select.value!=='selected_lgas'));
    wrap.append(header,label,list);return wrap;
  }
  function openGroupCoverageEditor(group) {
    const form=$('#recordForm'),fields=$('#formFields');form.dataset.type='group_coverage_edit';form.dataset.groupId=group.id;
    $('#dialogTitle').textContent=`Service coverage · ${group.official_name}`;$('#dialogStatus').textContent='';fields.innerHTML='';
    const notice=document.createElement('p');notice.className='form-intro full';notice.textContent='Choose all Kaduna State or select every LGA the group serves. This does not change the group’s office address.';
    fields.append(notice,createCoverageFields(group.support_group_coverage||[]));$('#recordDialog').showModal();
  }
  async function saveGroupCoverageEdit(event,formData) {
    const form=event.currentTarget,groupId=form.dataset.groupId,scope=formData.get('coverage_scope'),lgas=formData.getAll('coverage_lga');
    if(scope==='selected_lgas'&&!lgas.length){$('#saveRecord').disabled=false;setStatus($('#dialogStatus'),'Select at least one LGA for this group.');return;}
    if(!scope){$('#saveRecord').disabled=false;setStatus($('#dialogStatus'),'Choose statewide coverage or select specific LGAs.');return;}
    const {error}=await db.rpc('replace_support_group_coverage',{p_group_id:groupId,p_coverage_level:scope==='statewide'?'statewide':'lga',p_state:'Kaduna',p_lgas:scope==='statewide'?[]:lgas});
    $('#saveRecord').disabled=false;if(error){setStatus($('#dialogStatus'),error.message);return;}
    $('#recordDialog').close();form.reset();await showPage('groups');await loadPublicStrength();
  }
  async function saveRecord(event) {
    event.preventDefault(); const type = $('#recordForm').dataset.type,button=$('#saveRecord');
    if(type==='group_coverage_edit'){button.disabled=true;setStatus($('#dialogStatus'),'Saving coverage…');return saveGroupCoverageEdit(event,new FormData(event.currentTarget));}
    const def=formDefs[type];if(!def)return;
    button.disabled=true; setStatus($('#dialogStatus'),'Saving…'); const formData = new FormData(event.currentTarget);
    const coverageScope=type==='group'?formData.get('coverage_scope'):null,coverageLgas=type==='group'?formData.getAll('coverage_lga'):[]; const record = Object.fromEntries(formData.entries());
    delete record.coverage_scope;delete record.coverage_lga;
    Object.keys(record).forEach(k => { if (record[k] === '') record[k] = null; });
    if (type === 'group' && record.representative_informed !== 'true') { button.disabled=false; setStatus($('#dialogStatus'),'Registration cannot be saved without the representative’s informed consent.'); return; }
    if (type === 'group') {
      if(coverageScope==='selected_lgas'&&!coverageLgas.length){button.disabled=false;setStatus($('#dialogStatus'),'Select at least one LGA for this group’s service coverage.');return;}
      const officeAddress=String(record.office_address||'').trim();delete record.office_address;
      record.state='Kaduna';record.ward='';record.description='';
      record.created_by = state.user.id; record.representative_informed = record.representative_informed === 'true';
      record.public_index_opt_in = record.public_index_opt_in === 'true';
      ['category','ward','representative_role','other_executives','description'].forEach(key => { record[key] = record[key] || ''; });
      if (record.reported_membership !== null) record.reported_membership = Number(record.reported_membership);
      const {data:createdGroup,error:createError}=await db.from(def.table).insert(record).select('id').single();
      if(createError){button.disabled=false;setStatus($('#dialogStatus'),createError.message);return;}
      const {error:locationError}=await db.from('support_group_locations').insert({support_group_id:createdGroup.id,location_type:'head_office',state:'Kaduna',lga:record.lga,ward:'',address_line:officeAddress,landmark:'',is_primary:true});
      if(locationError){button.disabled=false;setStatus($('#dialogStatus'),`Group saved, but its address could not be saved: ${locationError.message}`);return;}
      const coverageRows=coverageScope==='statewide'?[{support_group_id:createdGroup.id,coverage_level:'statewide',state:'Kaduna',lga:null}]:coverageLgas.map(lga=>({support_group_id:createdGroup.id,coverage_level:'lga',state:'Kaduna',lga}));
      const {error:coverageError}=await db.from('support_group_coverage').insert(coverageRows);
      if(coverageError){button.disabled=false;setStatus($('#dialogStatus'),`Group and address saved, but coverage could not be saved: ${coverageError.message}`);return;}
      button.disabled=false;$('#recordDialog').close();event.currentTarget.reset();await loadBaseData();await showPage(state.page);return;
    }
    if (type === 'task') { record.created_by = state.user.id; record.description = record.description || ''; record.status = record.status || 'not_started'; }
    if (type === 'report') { record.submitted_by = state.user.id; record.reporting_period = record.reporting_period || ''; record.summary = record.summary || ''; record.attention_items = record.attention_items || ''; }
    if (type === 'meeting') { record.created_by = state.user.id; record.secretary_id = state.profile.id; record.minutes = record.minutes || ''; record.decisions = record.decisions || ''; record.action_points = record.action_points || ''; if (record.meeting_date) record.meeting_date = new Date(record.meeting_date).toISOString(); }
    const { error } = await db.from(def.table).insert(record); button.disabled=false;
    if (error) { setStatus($('#dialogStatus'),error.message); return; }
    $('#recordDialog').close(); event.currentTarget.reset(); await loadBaseData(); await showPage(state.page);
  }
  async function uploadDocument(event) {
    event.preventDefault(); const form = event.currentTarget, file = form.elements.file.files[0], status = $('#documentStatus'); if (!file) return;
    if (file.size > 10 * 1024 * 1024) return setStatus(status,'File must be 10 MB or smaller.');
    setStatus(status,'Uploading…'); const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g,'_'); const path = `${state.user.id}/${crypto.randomUUID()}-${safeName}`;
    const { error: uploadError } = await db.storage.from('official-documents').upload(path,file,{ upsert:false });
    if (uploadError) return setStatus(status,uploadError.message);
    const { error } = await db.from('documents').insert({ title: form.elements.title.value.trim(), category: form.elements.category.value, storage_path:path, uploaded_by:state.user.id });
    if (error) { await db.storage.from('official-documents').remove([path]); return setStatus(status,error.message); }
    form.reset(); setStatus(status,'Document uploaded.',true); await loadDocuments();
  }
  async function loadPublicLeadership() {
    if (!configured) return;
    const { data, error } = await db.from('leadership_profiles').select('office_title,full_name,biography,photo_path').eq('is_published',true).order('sort_order');
    if (error || !data?.length) return;
    const list = $('#publicLeadership'), directorCard=list.querySelector('[data-featured-director]'), existing=[...list.querySelectorAll('.leader-card h3')].map(h=>h.textContent.trim().toLowerCase()); list.innerHTML=''; if(directorCard) list.append(directorCard);
    data.filter(p => (p.office_title||'').toLowerCase()!=='director' && (p.full_name||'').toLowerCase()!=='hon. isa lawal' && !existing.includes((p.full_name||'').trim().toLowerCase())).forEach(p => { const card=document.createElement('article');card.className='leader-card';let photo;if(p.photo_path){photo=document.createElement('img');photo.src=p.photo_path.startsWith('http')?p.photo_path:db.storage.from('leadership-photos').getPublicUrl(p.photo_path).data.publicUrl;photo.alt=`Portrait of ${p.full_name||p.office_title}`;}else{photo=document.createElement('div');photo.textContent='Photo coming soon';}photo.classList.add('leader-photo');const body=document.createElement('div'),role=document.createElement('span'),h=document.createElement('h3'),bio=document.createElement('p');role.className='leader-role';role.textContent=p.office_title;h.textContent=p.full_name||p.office_title;bio.textContent=p.biography||p.office_title;body.append(role,h,bio);card.append(photo,body);list.append(card); });
  }
  async function loadPublicStrength(){
    const groups=$('#publicMetricGroups'),lgas=$('#publicMetricLgas'),reach=$('#publicMetricReach'),meter=$('#publicCoverageMeter'),updated=$('#publicMetricUpdated');
    if(!configured){updated.textContent='Public figures will appear when the data service is connected.';$('#publicStrengthList').innerHTML='<p class="empty-state">The Strength Index is unavailable right now.</p>';return;}
    const [summaryResult,indexResult]=await Promise.all([db.rpc('get_public_strength_summary'),db.rpc('get_public_strength_index')]);
    if(summaryResult.error||indexResult.error){updated.textContent='Approved coverage is temporarily unavailable.';$('#publicStrengthCount').textContent='Index unavailable';$('#publicStrengthList').innerHTML='<p class="empty-state">The approved public index could not be loaded. Staff and registry information remain private.</p>';return;}
    const summary=Array.isArray(summaryResult.data)?summaryResult.data[0]:summaryResult.data||{};
    const groupCount=Number(summary.approved_group_count)||0,lgaCount=Number(summary.lgas_reached)||0,lgaTotal=Number(summary.lga_total)||23,percent=Math.max(0,Math.min(100,Number(summary.reach_percent)||0));
    groups.textContent=groupCount.toLocaleString('en-NG');lgas.textContent=`${lgaCount} / ${lgaTotal}`;reach.textContent=`${percent.toFixed(1)}%`;meter.style.width=`${percent}%`;
    updated.textContent=summary.last_approved_at?`Last Director approval: ${new Intl.DateTimeFormat('en-NG',{day:'numeric',month:'long',year:'numeric'}).format(new Date(summary.last_approved_at))}`:'No groups have been approved for public display yet.';
    state.publicIndexRows=indexResult.data||[];renderPublicStrengthIndex();
  }
  function renderPublicStrengthIndex(){
    const host=$('#publicStrengthList'),query=($('#publicStrengthSearch')?.value||'').trim().toLowerCase(),rows=state.publicIndexRows.filter(row=>(row.group_name||'').toLowerCase().includes(query));
    $('#publicStrengthCount').textContent=`${state.publicIndexRows.length.toLocaleString('en-NG')} approved ${state.publicIndexRows.length===1?'group':'groups'}`;host.innerHTML='';
    if(!rows.length){const empty=document.createElement('p');empty.className='empty-state';empty.textContent=state.publicIndexRows.length?'No approved groups match that search.':'No groups have been approved for the public Strength Index yet.';host.append(empty);return;}
    rows.forEach(group=>{const item=document.createElement('article');item.className='public-strength-row';const rank=document.createElement('span');rank.className='strength-rank';rank.textContent=String(state.publicIndexRows.indexOf(group)+1).padStart(2,'0');const identity=document.createElement('div');identity.className='strength-identity';const name=document.createElement('strong');name.textContent=group.group_name;const detail=document.createElement('span');detail.textContent=`${Number(group.lgas_covered)||0} of 23 LGAs covered`;identity.append(name,detail);const track=document.createElement('div');track.className='strength-track';track.setAttribute('role','img');track.setAttribute('aria-label',`${group.strength_percent}% LGA coverage`);const bar=document.createElement('i');bar.style.width=`${Math.max(0,Math.min(100,Number(group.strength_percent)||0))}%`;track.append(bar);const score=document.createElement('strong');score.className='strength-score';score.textContent=`${(Number(group.strength_percent)||0).toFixed(1)}%`;item.append(rank,identity,track,score);host.append(item);});
  }
  async function loadLeadershipAdmin() {
    const host=$('#leadershipAdminList');host.innerHTML='<p class="empty-state">Loading officer profiles…</p>';
    const {data,error}=await db.from('leadership_profiles').select('*').order('sort_order').order('office_title');
    host.innerHTML='';if(error){host.textContent=error.message;return;} if(!data?.length){host.innerHTML='<p class="empty-state panel">No profiles have been added yet.</p>';return;}
    data.forEach(p=>{const card=document.createElement('article');card.className='leadership-admin-card';let photo;if(p.photo_path){photo=document.createElement('img');photo.src=p.photo_path.startsWith('http')?p.photo_path:db.storage.from('leadership-photos').getPublicUrl(p.photo_path).data.publicUrl;photo.alt='';}else{photo=document.createElement('div');photo.className='admin-photo-empty';photo.textContent='No photo';}if(photo.tagName==='IMG')photo.className='admin-officer-photo';const body=document.createElement('div'),status=document.createElement('span'),title=document.createElement('strong'),office=document.createElement('p'),actions=document.createElement('div'),edit=document.createElement('button'),toggle=document.createElement('button'),remove=document.createElement('button');status.className=`badge ${p.is_published?'green':'gold'}`;status.textContent=p.is_published?'Published':'Draft';title.textContent=p.full_name;office.textContent=`${p.office_title}${p.biography?` · ${p.biography}`:''}`;edit.type=toggle.type=remove.type='button';edit.className=toggle.className=remove.className='text-action';edit.textContent='Edit';toggle.textContent=p.is_published?'Unpublish':'Publish';remove.textContent='Delete';edit.addEventListener('click',()=>fillLeadershipForm(p));toggle.addEventListener('click',()=>updateLeadership(p.id,{is_published:!p.is_published}));remove.addEventListener('click',()=>deleteLeadership(p.id));actions.append(edit,toggle,remove);body.append(status,title,office,actions);card.append(photo,body);host.append(card);});
  }
  function fillLeadershipForm(p){const f=$('#leadershipForm');['id','office_title','full_name','biography','sort_order'].forEach(k=>f.elements[k].value=p[k]??'');f.elements.is_published.checked=Boolean(p.is_published);$('#cancelLeadershipEdit').classList.remove('hidden');$('#saveLeadership').textContent='Update officer profile';window.scrollTo({top:0,behavior:'smooth'});}
  function clearLeadershipForm(){const f=$('#leadershipForm');f.reset();f.elements.id.value='';f.elements.sort_order.value='10';$('#cancelLeadershipEdit').classList.add('hidden');$('#saveLeadership').textContent='Save officer profile';}
  async function updateLeadership(id,values){const {error}=await db.from('leadership_profiles').update(values).eq('id',id);if(error)return setStatus($('#leadershipStatus'),error.message);await loadLeadershipAdmin();await loadPublicLeadership();}
  async function deleteLeadership(id){if(!window.confirm('Delete this officer profile?'))return;const {error}=await db.from('leadership_profiles').delete().eq('id',id);if(error)return setStatus($('#leadershipStatus'),error.message);await loadLeadershipAdmin();await loadPublicLeadership();}
  async function saveLeadershipProfile(event){event.preventDefault();const f=event.currentTarget,b=$('#saveLeadership');b.disabled=true;setStatus($('#leadershipStatus'),'Saving profile…');let photoPath='';const oldId=f.elements.id.value; if(f.elements.photo.files[0]){const file=f.elements.photo.files[0];if(file.size>5*1024*1024){b.disabled=false;return setStatus($('#leadershipStatus'),'Portrait must be 5 MB or smaller.');}if(!['image/jpeg','image/png','image/webp'].includes(file.type)){b.disabled=false;return setStatus($('#leadershipStatus'),'Choose a JPG, PNG or WebP image.');}photoPath=`${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;const {error:uploadError}=await db.storage.from('leadership-photos').upload(photoPath,file,{upsert:false});if(uploadError){b.disabled=false;return setStatus($('#leadershipStatus'),uploadError.message);}}else if(oldId){const {data}=await db.from('leadership_profiles').select('photo_path').eq('id',oldId).single();photoPath=data?.photo_path||'';}
    const record={office_title:f.elements.office_title.value.trim(),full_name:f.elements.full_name.value.trim(),biography:f.elements.biography.value.trim(),photo_path:photoPath||null,sort_order:Number(f.elements.sort_order.value)||0,is_published:f.elements.is_published.checked};const query=oldId?db.from('leadership_profiles').update(record).eq('id',oldId):db.from('leadership_profiles').insert(record);const {error}=await query;b.disabled=false;if(error)return setStatus($('#leadershipStatus'),error.message);clearLeadershipForm();setStatus($('#leadershipStatus'),'Officer profile saved.',true);await loadLeadershipAdmin();await loadPublicLeadership();}
  function bind() {
    ['openLogin','heroLogin','bottomLogin'].forEach(id => $('#'+id).addEventListener('click', showLogin));
    $('#backToSite').addEventListener('click', showPublic); $('#loginForm').addEventListener('submit', signIn); $('#resetPassword').addEventListener('click', resetPassword); $('#recoveryForm').addEventListener('submit',updatePassword); $('#leadershipForm').addEventListener('submit',saveLeadershipProfile); $('#cancelLeadershipEdit').addEventListener('click',clearLeadershipForm);
    $('#signOut').addEventListener('click', async () => { await db.auth.signOut(); showPublic(); });
    $('#sideNav').addEventListener('click', e => { const b=e.target.closest('[data-page]'); if(b){showPage(b.dataset.page);if(window.matchMedia('(max-width: 650px)').matches){$('.sidebar').classList.remove('open');$('#menuToggle').setAttribute('aria-expanded','false');}} });
    document.addEventListener('click', e => { const open=e.target.closest('[data-open-form]'); if(open) openForm(open.dataset.openForm); const go=e.target.closest('[data-goto]'); if(go) showPage(go.dataset.goto); });
    $('#recordForm').addEventListener('submit', saveRecord); $('#closeDialog').addEventListener('click',()=>$('#recordDialog').close()); $('#cancelDialog').addEventListener('click',()=>$('#recordDialog').close()); $('#documentForm').addEventListener('submit',uploadDocument);
    $('#exportGroups').addEventListener('click',exportGroups);
    $('#groupSearch').addEventListener('input',()=>renderGroups(state.groupRows)); $('#groupStatusFilter').addEventListener('change',()=>renderGroups(state.groupRows));
    $('#publicStrengthSearch').addEventListener('input',renderPublicStrengthIndex);
    $('#menuToggle').addEventListener('click',()=>{const side=$('.sidebar'),open=side.classList.toggle('open');$('#menuToggle').setAttribute('aria-expanded',String(open));});
  }
  bind();
  loadPublicStrength();
  if (configured) {
    loadPublicLeadership();
    db.auth.getSession().then(({data}) => { if (!state.recoveryMode) enterWorkspace(data.session?.user || null); });
    if (window.location.hash.includes('type=recovery')) {
      state.recoveryMode = true; showLogin(); $('#loginForm').classList.add('hidden'); $('#resetPassword').classList.add('hidden'); $('#recoveryForm').classList.remove('hidden');
    }
    db.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') { state.recoveryMode=true; showLogin(); $('#loginForm').classList.add('hidden'); $('#resetPassword').classList.add('hidden'); $('#recoveryForm').classList.remove('hidden'); }
      if (!session?.user && state.user) { state.user=null; state.profile=null; showPublic(); }
    });
  }
})();














