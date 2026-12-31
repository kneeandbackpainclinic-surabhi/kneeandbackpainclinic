// Webinar Funnel Analytics, Event Editor, Attendance & Daily Checks Controller
(function () {
  'use strict';

  const AUTH_STORAGE_KEY = 'clinic_admin_token';
  let webinarData = null;

  function getAuthToken() {
    return sessionStorage.getItem(AUTH_STORAGE_KEY) || localStorage.getItem(AUTH_STORAGE_KEY) || '';
  }

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtCurrency(val) {
    if (val === 'Unavailable' || val === null || val === undefined) return 'Unavailable';
    return '₹' + Number(val).toLocaleString('en-IN');
  }

  function getFilterParams() {
    const p = new URLSearchParams();
    p.set('admin', '1');
    const dateFrom = document.getElementById('wf-date-from')?.value || '';
    const dateTo = document.getElementById('wf-date-to')?.value || '';
    const source = document.getElementById('wf-source')?.value || '';
    const campaign = document.getElementById('wf-campaign')?.value || '';
    const keyword = document.getElementById('wf-keyword')?.value || '';
    const device = document.getElementById('wf-device')?.value || '';
    const excludeTestsEl = document.getElementById('wf-exclude-tests');
    const excludeTests = excludeTestsEl ? excludeTestsEl.checked : true;
    if (dateFrom) p.set('date_from', dateFrom);
    if (dateTo) p.set('date_to', dateTo);
    if (source) p.set('source', source);
    if (campaign) p.set('campaign', campaign);
    if (keyword) p.set('keyword', keyword);
    if (device) p.set('device', device);
    p.set('exclude_tests', excludeTests ? '1' : '0');
    return p;
  }

  function populateSelect(id, items, defaultLabel) {
    const el = document.getElementById(id);
    if (!el) return;
    const prev = el.value;
    el.innerHTML = `<option value="">${esc(defaultLabel)}</option>` + (items || []).map(v => `<option value="${esc(v)}" ${v === prev ? 'selected' : ''}>${esc(v)}</option>`).join('');
  }

  async function fetchWebinarAnalytics(webinarId) {
    const token = getAuthToken();
    if (!token) return;

    try {
      const p = getFilterParams();
      if (webinarId) p.set('webinar_id', webinarId);
      const resp = await fetch(`/api/get-webinar-metrics?${p.toString()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Admin-Key': token
        }
      });
      if (!resp.ok) return;
      const data = await resp.json();
      if (data && data.success) {
        webinarData = data;
        renderWebinarDashboard();
      }
    } catch (e) {
      console.warn('Webinar analytics fetch notice:', e);
    }
  }

  function renderWebinarDashboard() {
    if (!webinarData) return;
    const { event, totals, rates, bySource, buttonLocations, postWebinarSummary, dailyChecks, registrations, waitlist, events, filterOptions, trackingConfig } = webinarData;

    // Populate filter dropdowns
    if (filterOptions) {
      populateSelect('wf-source', filterOptions.sources, 'All Sources');
      populateSelect('wf-campaign', filterOptions.campaigns, 'All Campaigns');
      populateSelect('wf-keyword', filterOptions.keywords, 'All Keywords');
      populateSelect('wf-device', filterOptions.devices, 'All Devices');
    }

    // Google Ads configuration banner
    const gadsBanner = document.getElementById('webinar-gads-banner');
    if (gadsBanner && trackingConfig) {
      if (!trackingConfig.configured) {
        gadsBanner.style.display = 'block';
        gadsBanner.innerHTML = `<strong>Google Ads Conversion Tracking Pending:</strong> Missing environment variable(s): <code>${esc((trackingConfig.missing || []).join(', '))}</code>. Primary conversion event will not fire until configured.`;
      } else {
        gadsBanner.style.display = 'none';
      }
    }

    // Event Selector
    const sel = document.getElementById('webinar-selector');
    if (sel && Array.isArray(events)) {
      sel.innerHTML = events.map(ev => `<option value="${esc(ev.webinar_id)}" ${ev.webinar_id === event.webinar_id ? 'selected' : ''}>${esc(ev.date_display)} (${esc(ev.webinar_id)})</option>`).join('');
    }

    // Badge & 7-Stage KPIs
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    set('badge-webinar-regs', totals.registrations);
    set('wkpi-visitors', totals.unique_visitors);
    set('wkpi-cta', totals.cta_clicks);
    set('wkpi-cta-rate', rates.visitor_to_cta_pct !== null ? `${rates.visitor_to_cta_pct}% of visitors` : '—');
    set('wkpi-starts', totals.form_starts);
    set('wkpi-starts-rate', rates.cta_to_form_start_pct !== null ? `${rates.cta_to_form_start_pct}% of CTA clicks` : '—');
    set('wkpi-abandon', totals.form_abandonment || 0);
    set('wkpi-abandon-rate', rates.form_abandonment_pct !== null && rates.form_abandonment_pct !== undefined ? `${rates.form_abandonment_pct}% of starts` : '—');
    set('wkpi-errors', totals.form_errors || 0);
    set('wkpi-regs', totals.registrations);
    set('wkpi-waitlist', `Waitlist: ${totals.waitlist_count} · Tests excl.: ${totals.test_registrations_excluded || 0}`);
    set('wkpi-cvr', rates.visitor_to_reg_pct !== null ? `${rates.visitor_to_reg_pct}%` : '—');
    set('wkpi-secondary', `${totals.consultation_clicks || 0} / ${totals.call_clicks || 0}`);
    set('wkpi-video-stats', `Video: ${totals.video_plays || 0} play / ${totals.video_50 || 0} 50% / ${totals.video_completes || 0} done`);
    set('wkpi-wa', totals.wa_delivered);
    set('wkpi-wa-fail', `${totals.wa_failed} failed`);
    set('wkpi-joins', totals.join_clicks);
    set('wkpi-join-rate', rates.reg_to_join_click_pct !== null ? `${rates.reg_to_join_click_pct}% of registrants` : '—');
    set('wkpi-attended', totals.confirmed_attendance);
    set('wkpi-attend-rate', rates.reg_to_attend_pct !== null ? `${rates.reg_to_attend_pct}% of registrants` : 'Unavailable');
    set('wkpi-cpr', fmtCurrency(totals.cost_per_registration));
    set('wkpi-cpa', `Cost/Attendee: ${fmtCurrency(totals.cost_per_attendee)}`);

    // Post-Webinar Drop-off Summary
    const dropBox = document.getElementById('webinar-dropoff-summary');
    if (dropBox) {
      const ld = postWebinarSummary?.largest_drop_off;
      if (ld) {
        dropBox.innerHTML = `<strong>Largest Observed Drop-Off:</strong> ${esc(ld.from)} → ${esc(ld.to)}<br>
          Dropped <strong>${ld.dropped_count}</strong> of ${ld.fromCount} (${ld.drop_rate_pct}% drop-off; ${ld.toCount} continued).`;
      } else {
        dropBox.innerHTML = `No stage meets the minimum sample size yet (min visitors: ${postWebinarSummary?.min_sample_visitors || 30}, min registrations: ${postWebinarSummary?.min_sample_registrations || 5}).`;
      }
    }

    const locBox = document.getElementById('webinar-cta-locations');
    if (locBox) {
      const entries = Object.entries(buttonLocations || {});
      locBox.innerHTML = entries.length
        ? '<strong>CTA Clicks by Location:</strong> ' + entries.map(([k, v]) => `${esc(k)}: ${v}`).join(' · ')
        : 'CTA button location clicks will appear here as visitors click.';
    }

    // Daily Checks
    const checksBox = document.getElementById('webinar-daily-checks');
    if (checksBox && Array.isArray(dailyChecks)) {
      checksBox.innerHTML = dailyChecks.map(c => {
        const icon = c.status === 'alert' ? '🔴' : (c.status === 'warn' ? '🟡' : (c.status === 'insufficient_sample' ? '⚪' : '🟢'));
        return `<div style="display:flex; justify-content:space-between; gap:8px; border-bottom:1px dashed #e2e8f0; padding-bottom:4px;">
          <span>${icon} <strong>${esc(c.label)}</strong></span>
          <span style="color:var(--admin-muted); text-align:right;">${esc(c.detail)}</span>
        </div>`;
      }).join('');
    }

    // Breakdown by Acquisition Source
    const srcTbody = document.getElementById('webinar-source-tbody');
    if (srcTbody) {
      if (!bySource || bySource.length === 0) {
        srcTbody.innerHTML = '<tr><td colspan="11" style="text-align:center; padding:18px; color:var(--admin-muted);">No webinar traffic or registrations recorded yet.</td></tr>';
      } else {
        srcTbody.innerHTML = bySource.map(s => `<tr>
          <td><strong>${esc(s.source)}</strong></td>
          <td>${s.unique_visitors}</td>
          <td>${s.cta_clicks}</td>
          <td>${s.form_starts}</td>
          <td><strong>${s.registrations}</strong></td>
          <td>${s.wa_delivered} / ${s.wa_failed}</td>
          <td>${s.join_clicks}</td>
          <td>${s.confirmed_attendance}</td>
          <td>${s.spend === null ? 'Unavailable' : fmtCurrency(s.spend)}</td>
          <td>${fmtCurrency(s.cost_per_registration)}</td>
          <td>${fmtCurrency(s.cost_per_attendee)}</td>
        </tr>`).join('');
      }
    }

    // Populate Event Editor Form
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v ?? ''; };
    setVal('wev-id', event.webinar_id);
    setVal('wev-date', event.date_display);
    setVal('wev-time', event.time_display);
    setVal('wev-start-iso', event.start_iso);
    setVal('wev-status', event.status || 'open');
    setVal('wev-join-url', event.join_url || '');
    setVal('wev-video-url', event.video_url || '');
    setVal('wev-min-visitors', event.min_sample_visitors || 30);
    setVal('wev-min-regs', event.min_sample_registrations || 5);
    setVal('wev-ad-spend', JSON.stringify(event.ad_spend || {}));

    renderRegistrantsTable();
    renderWaitlistTable();
  }

  function renderRegistrantsTable() {
    if (!webinarData) return;
    const tbody = document.getElementById('webinar-regs-tbody');
    const countEl = document.getElementById('webinar-reg-count');
    const search = (document.getElementById('webinar-reg-search')?.value || '').toLowerCase().trim();
    const list = (webinarData.registrations || []).filter(r => {
      if (!search) return true;
      return `${r.registration_id} ${r.name} ${r.phone} ${r.source} ${r.utm_campaign}`.toLowerCase().includes(search);
    });
    if (countEl) countEl.textContent = list.length;
    if (!tbody) return;

    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:24px; color:var(--admin-muted);">No matching webinar registrations.</td></tr>';
      return;
    }

    tbody.innerHTML = list.map(r => {
      const waStatus = r.confirmation_whatsapp?.status || 'pending';
      const waBadge = waStatus === 'sent'
        ? '<span class="badge" style="background:#dcfce7;color:#166534;">Sent</span>'
        : (waStatus === 'failed' ? `<span class="badge" style="background:#fee2e2;color:#991b1b;" title="${esc(r.confirmation_whatsapp?.error || '')}">Failed</span>` : `<span class="badge">${esc(waStatus)}</span>`);
      const regTime = r.registered_at ? new Date(r.registered_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
      const attended = r.attended === true;
      const isTest = r.is_test === true;

      return `<tr style="${isTest ? 'opacity:0.65; background:#fefce8;' : ''}">
        <td><strong>${esc(r.registration_id)}</strong><div style="font-size:0.74rem;color:var(--admin-muted);">${esc(regTime)}</div></td>
        <td><strong>${esc(r.name)}</strong><div style="font-size:0.78rem;color:var(--admin-muted);">+91 ${esc(r.phone)}</div></td>
        <td><strong>${esc(r.source || 'direct')}</strong><div style="font-size:0.74rem;color:var(--admin-muted);">${esc(r.utm_campaign || '')}</div></td>
        <td>${r.marketing_consent ? 'Opted In' : 'Webinar Only'}</td>
        <td>${waBadge}</td>
        <td>${Number(r.join_clicks) || 0}</td>
        <td>
          <button type="button" class="btn-toggle-attendance" data-reg-id="${esc(r.registration_id)}" data-attended="${attended ? '1' : '0'}" style="padding:4px 10px; border-radius:6px; border:1px solid ${attended ? '#16a34a' : '#cbd5e1'}; background:${attended ? '#dcfce7' : '#fff'}; color:${attended ? '#166534' : '#334155'}; font-weight:700; font-size:0.76rem; cursor:pointer;">
            ${attended ? '✓ Attended' : 'Mark Attended'}
          </button>
        </td>
        <td>
          <button type="button" class="btn-toggle-test" data-reg-id="${esc(r.registration_id)}" data-is-test="${isTest ? '1' : '0'}" style="padding:4px 10px; border-radius:6px; border:1px solid ${isTest ? '#f59e0b' : '#cbd5e1'}; background:${isTest ? '#fef3c7' : '#fff'}; color:${isTest ? '#92400e' : '#334155'}; font-weight:700; font-size:0.76rem; cursor:pointer;">
            ${isTest ? 'Test' : 'Mark Test'}
          </button>
        </td>
      </tr>`;
    }).join('');

    tbody.querySelectorAll('.btn-toggle-test').forEach(btn => {
      btn.addEventListener('click', async () => {
        const regId = btn.getAttribute('data-reg-id');
        const nextTest = btn.getAttribute('data-is-test') !== '1';
        const token = getAuthToken();
        btn.disabled = true;
        await fetch('/api/get-webinar-metrics', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Admin-Key': token },
          body: JSON.stringify({
            action: 'mark_test',
            webinar_id: webinarData.event.webinar_id,
            registration_id: regId,
            is_test: nextTest
          })
        });
        await fetchWebinarAnalytics(webinarData.event.webinar_id);
      });
    });

    tbody.querySelectorAll('.btn-toggle-attendance').forEach(btn => {
      btn.addEventListener('click', async () => {
        const regId = btn.getAttribute('data-reg-id');
        const nextAtt = btn.getAttribute('data-attended') !== '1';
        const token = getAuthToken();
        btn.disabled = true;
        await fetch('/api/get-webinar-metrics', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Admin-Key': token },
          body: JSON.stringify({
            action: 'mark_attendance',
            webinar_id: webinarData.event.webinar_id,
            registration_id: regId,
            attended: nextAtt,
            attendance_source: 'manual_admin'
          })
        });
        await fetchWebinarAnalytics(webinarData.event.webinar_id);
      });
    });
  }

  function renderWaitlistTable() {
    if (!webinarData) return;
    const tbody = document.getElementById('webinar-waitlist-tbody');
    const countEl = document.getElementById('webinar-waitlist-count');
    const list = webinarData.waitlist || [];
    if (countEl) countEl.textContent = list.length;
    if (!tbody) return;
    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:16px; color:var(--admin-muted);">No waitlist entries yet.</td></tr>';
      return;
    }
    tbody.innerHTML = list.map(w => `<tr>
      <td>${esc(w.waitlist_id)}</td>
      <td>${esc(w.name)}</td>
      <td>+91 ${esc(w.phone)}</td>
      <td>${esc(w.source || 'direct')}</td>
      <td>${w.created_at ? new Date(w.created_at).toLocaleString('en-IN') : '—'}</td>
    </tr>`).join('');
  }

  document.addEventListener('DOMContentLoaded', () => {
    // Poll briefly until admin login completes, then load webinar analytics
    const tryLoad = () => {
      const app = document.getElementById('admin-app');
      if (getAuthToken() && app && app.style.display !== 'none') {
        fetchWebinarAnalytics();
      } else {
        setTimeout(tryLoad, 600);
      }
    };
    tryLoad();

    document.getElementById('btn-refresh-webinar')?.addEventListener('click', () => {
      fetchWebinarAnalytics(document.getElementById('webinar-selector')?.value);
    });
    document.getElementById('btn-apply-wf-filters')?.addEventListener('click', () => {
      fetchWebinarAnalytics(document.getElementById('webinar-selector')?.value);
    });
    document.getElementById('wf-exclude-tests')?.addEventListener('change', () => {
      fetchWebinarAnalytics(document.getElementById('webinar-selector')?.value);
    });
    document.getElementById('btn-reset-wf-filters')?.addEventListener('click', () => {
      ['wf-date-from', 'wf-date-to', 'wf-source', 'wf-campaign', 'wf-keyword', 'wf-device'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      fetchWebinarAnalytics(document.getElementById('webinar-selector')?.value);
    });
    document.getElementById('webinar-selector')?.addEventListener('change', (e) => {
      fetchWebinarAnalytics(e.target.value);
    });
    document.getElementById('webinar-reg-search')?.addEventListener('input', renderRegistrantsTable);

    document.getElementById('webinar-event-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const token = getAuthToken();
      let adSpend = {};
      try {
        adSpend = JSON.parse(document.getElementById('wev-ad-spend')?.value || '{}');
      } catch {
        alert('Invalid Ad Spend JSON format.');
        return;
      }

      const payload = {
        action: 'save_event',
        event: {
          webinar_id: document.getElementById('wev-id')?.value,
          date_display: document.getElementById('wev-date')?.value.trim(),
          time_display: document.getElementById('wev-time')?.value.trim(),
          start_iso: document.getElementById('wev-start-iso')?.value.trim(),
          registration_closes_at: document.getElementById('wev-start-iso')?.value.trim(),
          status: document.getElementById('wev-status')?.value,
          join_url: document.getElementById('wev-join-url')?.value.trim(),
          video_url: document.getElementById('wev-video-url')?.value.trim(),
          min_sample_visitors: Number(document.getElementById('wev-min-visitors')?.value) || 30,
          min_sample_registrations: Number(document.getElementById('wev-min-regs')?.value) || 5,
          ad_spend: adSpend
        }
      };

      const btn = document.getElementById('btn-save-webinar-event');
      if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
      try {
        const resp = await fetch('/api/get-webinar-metrics', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Admin-Key': token },
          body: JSON.stringify(payload)
        });
        if (resp.ok) {
          await fetchWebinarAnalytics(payload.event.webinar_id);
          alert('Webinar event settings saved.');
        } else {
          alert('Failed to save webinar event settings.');
        }
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Save Event Settings'; }
      }
    });

    document.getElementById('btn-run-daily-checks')?.addEventListener('click', async () => {
      await fetch('/api/send-reminders?type=webinar&run_checks=true').catch(() => {});
      await fetchWebinarAnalytics(webinarData?.event?.webinar_id);
    });

    document.getElementById('btn-send-joining-wa')?.addEventListener('click', async () => {
      if (!webinarData?.event?.webinar_id) return;
      if (!confirm('Send WhatsApp joining details to all registered (non-opted-out) participants who have not received them yet?')) return;
      const token = getAuthToken();
      const resp = await fetch('/api/get-webinar-metrics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Admin-Key': token },
        body: JSON.stringify({ action: 'send_joining_details', webinar_id: webinarData.event.webinar_id })
      });
      const res = await resp.json().catch(() => ({}));
      alert(`Joining details dispatch complete: ${res.sent || 0} sent, ${res.skipped || 0} skipped, ${res.failed || 0} failed.`);
      await fetchWebinarAnalytics(webinarData.event.webinar_id);
    });

    // Attendance Import Modal
    const attModal = document.getElementById('attendance-import-modal');
    document.getElementById('btn-open-attendance-import')?.addEventListener('click', () => {
      if (attModal) attModal.style.display = 'flex';
    });
    document.getElementById('btn-cancel-attendance-import')?.addEventListener('click', () => {
      if (attModal) attModal.style.display = 'none';
    });
    document.getElementById('btn-submit-attendance-import')?.addEventListener('click', async () => {
      const raw = (document.getElementById('attendance-import-textarea')?.value || '').trim();
      if (!raw) return;
      const tokens = raw.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);
      const records = tokens.map(t => t.startsWith('WREG-') ? { registration_id: t } : { phone: t });
      const token = getAuthToken();
      const resp = await fetch('/api/get-webinar-metrics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Admin-Key': token },
        body: JSON.stringify({ action: 'import_attendance', webinar_id: webinarData.event.webinar_id, records })
      });
      const res = await resp.json().catch(() => ({}));
      if (attModal) attModal.style.display = 'none';
      alert(`Attendance imported: ${res.matched || 0} matched, ${res.unmatched || 0} unmatched.`);
      await fetchWebinarAnalytics(webinarData.event.webinar_id);
    });

    // Export CSV
    document.getElementById('btn-export-webinar-csv')?.addEventListener('click', () => {
      const list = webinarData?.registrations || [];
      if (list.length === 0) { alert('No webinar registrations to export.'); return; }
      const headers = ['Registration ID', 'Webinar ID', 'Name', 'Phone', 'Source', 'Campaign', 'Marketing Consent', 'WA Confirmation', 'Join Clicks', 'Attended', 'Registered At'];
      const rows = list.map(r => [
        r.registration_id, r.webinar_id, r.name, r.phone, r.source, r.utm_campaign || '',
        r.marketing_consent ? 'Yes' : 'No', r.confirmation_whatsapp?.status || 'pending',
        r.join_clicks || 0, r.attended ? 'Yes' : 'No', r.registered_at || ''
      ].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`));
      const csv = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
      const a = document.createElement('a');
      a.href = encodeURI(csv);
      a.download = `Webinar_Registrations_${webinarData.event.webinar_id}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    });
  });
})();
