// Shared Webinar Store, Registration Deduplication, Funnel Analytics & Daily Health Checks
// Backed by Supabase `public.webinar_event_logs` (immediate live persistence) & `public.leads`

import {
  AGENTBANDHU_MESSAGES_ENDPOINT,
  formatPhoneNumber,
  buildAgentBandhuPayload
} from './whatsapp-templates.js';

export const DEFAULT_WEBINAR_ID = 'webinar_2027_01_17';

export const DEFAULT_WEBINAR_EVENT = {
  webinar_id: DEFAULT_WEBINAR_ID,
  title: 'When knee or back pain makes everyday movement harder, what should you do next?',
  subtitle: 'Free live online webinar with Dr. Surabhi Vaidya',
  topic: 'Recurring knee and back pain',
  speaker: 'Dr. Surabhi Vaidya',
  date_display: 'Sunday, 17 January 2027',
  time_display: '11:00 AM IST',
  timezone: 'Asia/Kolkata',
  start_iso: '2027-01-17T11:00:00+05:30',
  registration_closes_at: '2027-01-17T11:00:00+05:30',
  format_note: 'Live only. No replay or recording will be provided.',
  status: 'open', // 'open' | 'closed' | 'waitlist'
  is_active: true,
  join_url: '',
  video_url: '',      // Evergreen webinar invitation video URL (YouTube/Vimeo/MP4)
  next_session: null, // Optional { webinar_id, date_display, time_display, start_iso, title }
  ad_spend: {},       // e.g. { google_ads: 5000, meta: 3000 }
  min_sample_visitors: 30,
  min_sample_registrations: 5,
  updated_at: '2026-12-12T10:00:00+05:30'
};

export function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://leqbwiexuzggdxgxngrm.supabase.co').trim();
  const key = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    'sb_publishable_nC7DTCfJj_vhf3YsK0LW9w_NKk54fd4'
  ).trim();
  return { url, key };
}

export async function supabaseFetch(path, options = {}) {
  const { url, key } = getSupabaseConfig();
  const headers = Object.assign(
    {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json'
    },
    options.headers || {}
  );
  return fetch(`${url}/rest/v1/${path}`, Object.assign({}, options, { headers }));
}

export function normalizeIndianPhone(raw) {
  if (!raw) return '';
  const digits = String(raw).replace(/[^0-9]/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) return digits;
  if (digits.length > 10) {
    const last10 = digits.slice(-10);
    if (/^[6-9]\d{9}$/.test(last10)) return last10;
  }
  return '';
}

export function deriveAcquisitionSource(attr = {}) {
  const gclid = (attr.gclid || '').trim();
  const gbraid = (attr.gbraid || '').trim();
  const wbraid = (attr.wbraid || '').trim();
  const utmSource = (attr.utm_source || attr.utmSource || '').trim().toLowerCase();
  const utmMedium = (attr.utm_medium || attr.utmMedium || '').trim().toLowerCase();
  const referrer = (attr.referrer || '').trim().toLowerCase();

  if (gclid || gbraid || wbraid || utmSource === 'google' || utmSource === 'google_ads' || utmSource === 'adwords') {
    return 'google_ads';
  }
  if (utmSource.includes('whatsapp') || utmMedium.includes('whatsapp') || utmSource === 'wa') {
    return 'whatsapp';
  }
  if (utmSource.includes('youtube') || referrer.includes('youtube.com') || referrer.includes('youtu.be')) {
    return 'youtube';
  }
  if (
    utmSource.includes('facebook') ||
    utmSource.includes('instagram') ||
    utmSource === 'fb' ||
    utmSource === 'ig' ||
    utmSource === 'meta' ||
    attr.fbclid
  ) {
    return 'meta';
  }
  if (utmSource) {
    return utmSource.replace(/[^a-z0-9_-]/g, '_');
  }
  if (referrer.includes('google.')) return 'organic_search';
  if (referrer) return 'referral';
  return 'direct';
}

export function buildConfirmationMessage(event) {
  const dateStr = event?.date_display || DEFAULT_WEBINAR_EVENT.date_display;
  const timeStr = event?.time_display || DEFAULT_WEBINAR_EVENT.time_display;
  return `Your seat is confirmed for ${dateStr} at ${timeStr}. We’ll send the joining details to your registered WhatsApp number. Please plan to attend live, as no recording will be shared.`;
}

export function computeEffectiveEventState(event) {
  const merged = Object.assign({}, DEFAULT_WEBINAR_EVENT, event || {});
  const nowMs = Date.now();
  const closesIso = merged.registration_closes_at || merged.start_iso;
  const closesMs = closesIso ? new Date(closesIso).getTime() : NaN;
  const isExpired = Number.isFinite(closesMs) && nowMs > closesMs;

  let effectiveStatus = merged.status || 'open';
  if (effectiveStatus === 'open' && isExpired) {
    effectiveStatus = (merged.next_session && merged.next_session.date_display) ? 'next_session' : 'waitlist';
  } else if (effectiveStatus === 'closed') {
    effectiveStatus = (merged.next_session && merged.next_session.date_display) ? 'next_session' : 'waitlist';
  }

  return Object.assign({}, merged, {
    is_expired: isExpired,
    effective_status: effectiveStatus
  });
}

export async function getActiveWebinarEvent(requestedWebinarId) {
  try {
    const filter = requestedWebinarId
      ? `webinar_id=eq.${encodeURIComponent(requestedWebinarId)}&event_type=eq.webinar_config&order=id.desc&limit=1`
      : `event_type=eq.webinar_config&order=id.desc&limit=10`;

    const resp = await supabaseFetch(`webinar_event_logs?${filter}`);
    if (resp.ok) {
      const rows = await resp.json();
      if (Array.isArray(rows) && rows.length > 0) {
        const activeRow = rows.find(r => r.event_data && r.event_data.is_active) || rows[0];
        if (activeRow && activeRow.event_data) {
          return computeEffectiveEventState(Object.assign({}, activeRow.event_data, { _db_row_id: activeRow.id }));
        }
      }
    }
  } catch (err) {
    console.warn('getActiveWebinarEvent fallback to default:', err.message);
  }
  return computeEffectiveEventState(DEFAULT_WEBINAR_EVENT);
}

export async function listWebinarEvents() {
  const byId = new Map();
  byId.set(DEFAULT_WEBINAR_ID, computeEffectiveEventState(DEFAULT_WEBINAR_EVENT));

  try {
    const resp = await supabaseFetch(`webinar_event_logs?event_type=eq.webinar_config&order=id.asc`);
    if (resp.ok) {
      const rows = await resp.json();
      if (Array.isArray(rows)) {
        for (const r of rows) {
          if (r.event_data && r.webinar_id) {
            byId.set(r.webinar_id, computeEffectiveEventState(Object.assign({}, r.event_data, { _db_row_id: r.id })));
          }
        }
      }
    }
  } catch (err) {
    console.warn('listWebinarEvents notice:', err.message);
  }

  return Array.from(byId.values());
}

export async function saveWebinarEvent(updates = {}) {
  const targetId = (updates.webinar_id || DEFAULT_WEBINAR_ID).trim();
  const current = await getActiveWebinarEvent(targetId);
  const nextData = Object.assign({}, current, updates, {
    webinar_id: targetId,
    updated_at: new Date().toISOString()
  });
  delete nextData._db_row_id;
  delete nextData.is_expired;
  delete nextData.effective_status;

  // Check if config row already exists for targetId
  let existingRowId = null;
  try {
    const checkResp = await supabaseFetch(
      `webinar_event_logs?webinar_id=eq.${encodeURIComponent(targetId)}&event_type=eq.webinar_config&select=id&order=id.desc&limit=1`
    );
    if (checkResp.ok) {
      const rows = await checkResp.json();
      if (Array.isArray(rows) && rows.length > 0) existingRowId = rows[0].id;
    }
  } catch {}

  if (existingRowId) {
    await supabaseFetch(`webinar_event_logs?id=eq.${existingRowId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        session_date: nextData.start_iso,
        event_data: nextData
      })
    });
  } else {
    await supabaseFetch('webinar_event_logs', {
      method: 'POST',
      body: JSON.stringify({
        webinar_id: targetId,
        session_date: nextData.start_iso,
        email: null,
        event_type: 'webinar_config',
        event_data: nextData,
        duration_seconds: 0
      })
    });
  }

  // Best-effort mirror to dedicated `webinar_events` table when RLS/service key allows
  await supabaseFetch('webinar_events', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      webinar_id: targetId,
      title: nextData.title,
      subtitle: nextData.subtitle,
      speaker: nextData.speaker,
      date_display: nextData.date_display,
      time_display: nextData.time_display,
      timezone: nextData.timezone,
      start_iso: nextData.start_iso,
      registration_closes_at: nextData.registration_closes_at,
      status: nextData.status,
      join_url: nextData.join_url || null,
      next_session: nextData.next_session || null,
      ad_spend: nextData.ad_spend || {},
      min_sample_visitors: Number(nextData.min_sample_visitors) || 30,
      min_sample_registrations: Number(nextData.min_sample_registrations) || 5,
      updated_at: nextData.updated_at
    })
  }).catch(() => {});

  return computeEffectiveEventState(nextData);
}

export async function isPhoneOptedOut(cleanPhone) {
  if (!cleanPhone) return false;
  try {
    const leadsResp = await supabaseFetch(`leads?phone=like.*${cleanPhone}*&opted_out=eq.true&select=id&limit=1`);
    if (leadsResp.ok) {
      const rows = await leadsResp.json();
      if (Array.isArray(rows) && rows.length > 0) return true;
    }
    const logResp = await supabaseFetch(`webinar_event_logs?event_type=eq.webinar_opt_out&email=eq.${cleanPhone}&select=id&limit=1`);
    if (logResp.ok) {
      const rows = await logResp.json();
      if (Array.isArray(rows) && rows.length > 0) return true;
    }
  } catch {}
  return false;
}

export async function setPhoneOptOut(cleanPhone, optedOut = true) {
  if (!cleanPhone) return;
  try {
    await supabaseFetch(`leads?phone=like.*${cleanPhone}*`, {
      method: 'PATCH',
      body: JSON.stringify({
        opted_out: optedOut,
        whatsapp_consent: !optedOut
      })
    });
  } catch {}

  if (optedOut) {
    await supabaseFetch('webinar_event_logs', {
      method: 'POST',
      body: JSON.stringify({
        webinar_id: DEFAULT_WEBINAR_ID,
        email: cleanPhone,
        event_type: 'webinar_opt_out',
        event_data: { phone: cleanPhone, opted_out_at: new Date().toISOString() }
      })
    }).catch(() => {});
  }
}

export async function recordFunnelEvent({
  webinarId = DEFAULT_WEBINAR_ID,
  stage,
  source = 'direct',
  buttonLocation = null,
  visitorId = null,
  sessionId = null,
  registrationId = null,
  utmSource = null,
  utmMedium = null,
  utmCampaign = null,
  utmContent = null,
  utmTerm = null,
  gclid = null,
  gbraid = null,
  wbraid = null,
  deviceType = null,
  meta = null
}) {
  if (!stage) return { recorded: false };

  // Never store PII in analytics events
  const safeMeta = meta && typeof meta === 'object' ? Object.assign({}, meta) : {};
  delete safeMeta.name;
  delete safeMeta.phone;
  delete safeMeta.email;
  delete safeMeta.symptoms;
  delete safeMeta.concern;

  try {
    // Deduplicate landing_visit / landing_page_view per (webinarId, visitorId)
    const isLandingView = stage === 'landing_visit' || stage === 'landing_page_view';
    if (isLandingView && visitorId) {
      const checkResp = await supabaseFetch(
        `webinar_event_logs?webinar_id=eq.${encodeURIComponent(webinarId)}&event_type=eq.funnel_event&email=eq.${encodeURIComponent(`visit:${visitorId}`)}&select=id&limit=1`
      );
      if (checkResp.ok) {
        const existing = await checkResp.json();
        if (Array.isArray(existing) && existing.length > 0) {
          return { recorded: false, deduplicated: true };
        }
      }
    }

    const keyCol = (isLandingView && visitorId)
      ? `visit:${visitorId}`
      : (registrationId ? `${stage}:${registrationId}` : (sessionId ? `${stage}:${sessionId}` : null));

    const resp = await supabaseFetch('webinar_event_logs', {
      method: 'POST',
      body: JSON.stringify({
        webinar_id: webinarId,
        email: keyCol,
        event_type: 'funnel_event',
        event_data: {
          stage,
          source: source || 'direct',
          button_location: buttonLocation || null,
          visitor_id: visitorId || null,
          session_id: sessionId || null,
          registration_id: registrationId || null,
          utm_source: utmSource || null,
          utm_medium: utmMedium || null,
          utm_campaign: utmCampaign || null,
          utm_content: utmContent || null,
          utm_term: utmTerm || null,
          gclid: gclid || null,
          gbraid: gbraid || null,
          wbraid: wbraid || null,
          device_type: deviceType || null,
          meta: safeMeta,
          recorded_at: new Date().toISOString()
        },
        duration_seconds: 0
      })
    });
    return { recorded: resp.ok };
  } catch (err) {
    console.warn('recordFunnelEvent warning:', err.message);
    return { recorded: false, error: err.message };
  }
}

export async function dispatchWebinarWhatsApp({
  toPhone,
  name,
  webinar,
  kind = 'confirmation', // 'confirmation' | '24h' | '1h' | 'joining'
  registrationId,
  isTest = false,
  apiKeyOverride = ''
}) {
  const apiKey = (
    apiKeyOverride ||
    process.env.AGENTBANDHU_API_KEY ||
    process.env.META_WHATSAPP_ACCESS_TOKEN ||
    ''
  ).trim();

  if (!apiKey) {
    return { sent: false, error: 'Missing AgentBandhu API key (AGENTBANDHU_API_KEY / META_WHATSAPP_ACCESS_TOKEN)' };
  }

  const formattedTo = formatPhoneNumber(toPhone);
  const participantName = (name || 'Participant').trim();
  const dateDisplay = webinar?.date_display || DEFAULT_WEBINAR_EVENT.date_display;
  const timeDisplay = webinar?.time_display || DEFAULT_WEBINAR_EVENT.time_display;
  const joinUrl = (webinar?.join_url || '').trim();
  const trackedJoinUrl = joinUrl && registrationId && !isTest
    ? `https://kneeandbackpainrelief.com/api/webinar-webhook?action=join&reg_id=${encodeURIComponent(registrationId)}&webinar_id=${encodeURIComponent(webinar?.webinar_id || DEFAULT_WEBINAR_ID)}`
    : (joinUrl || '');

  let line1 = '';
  let line2 = '';
  let line3 = '';

  if (kind === '24h') {
    line1 = `Reminder: Dr. Surabhi Vaidya's free live webinar on recurring knee and back pain is tomorrow (${dateDisplay}) at ${timeDisplay}.`;
    line2 = trackedJoinUrl
      ? `Joining link: ${trackedJoinUrl}`
      : 'Your joining link will be sent on WhatsApp before the session begins.';
    line3 = 'Please plan to attend live, as no recording will be shared. Reply STOP to opt out.';
  } else if (kind === '1h') {
    line1 = `Reminder: Dr. Surabhi Vaidya's free live webinar starts in 1 hour (${timeDisplay}).`;
    line2 = trackedJoinUrl
      ? `Join live here: ${trackedJoinUrl}`
      : 'Please check WhatsApp for your session joining link shortly.';
    line3 = 'Live only — no recording will be shared. Reply STOP to opt out.';
  } else if (kind === 'joining') {
    if (!trackedJoinUrl) {
      return { sent: false, skipped: true, reason: 'missing_join_url' };
    }
    line1 = `Here are your joining details for Dr. Surabhi Vaidya's free live webinar on ${dateDisplay} at ${timeDisplay}.`;
    line2 = `Join link: ${trackedJoinUrl}`;
    line3 = 'Please join a few minutes early. Live only — no recording will be shared. Reply STOP to opt out.';
  } else {
    // Immediate registration confirmation
    line1 = `Your seat is confirmed for Dr. Surabhi Vaidya's free live webinar for ${dateDisplay} at ${timeDisplay}.`;
    line2 = 'We will send the joining details to your registered WhatsApp number before the session.';
    line3 = 'Please plan to attend live, as no recording will be shared. Reply STOP to opt out.';
  }

  try {
    const payload = buildAgentBandhuPayload({
      to: formattedTo,
      templateName: 'surabhi_v4_no_image',
      variables: [participantName, line1, line2, line3],
      reference: `web_${kind}_${registrationId || Date.now()}`
    });

    const resp = await fetch(AGENTBANDHU_MESSAGES_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'x-api-key': apiKey,
        'api-key': apiKey
      },
      body: JSON.stringify(payload)
    });

    const raw = await resp.text();
    let data = {};
    try { data = JSON.parse(raw); } catch { data = { raw }; }

    if (!resp.ok) {
      return {
        sent: false,
        status: resp.status,
        template: 'surabhi_v4_no_image',
        error: data?.error?.message || data?.message || raw || `HTTP ${resp.status}`,
        data
      };
    }

    return {
      sent: true,
      status: resp.status,
      template: 'surabhi_v4_no_image',
      reference: payload.reference,
      data
    };
  } catch (err) {
    return { sent: false, template: 'surabhi_v4_no_image', error: err.message };
  }
}

export async function registerForWebinar({
  name,
  phone,
  webinarId,
  marketingConsent = false,
  attribution = {},
  sessionId = null,
  visitorId = null
}) {
  const cleanName = (name || '').trim();
  const cleanPhone = normalizeIndianPhone(phone);

  if (!cleanName || cleanName.length < 2) {
    return { ok: false, status: 400, error: 'Please enter your name (at least 2 characters).' };
  }
  if (!cleanPhone) {
    return { ok: false, status: 400, error: 'Please enter a valid 10-digit Indian WhatsApp mobile number.' };
  }

  const event = await getActiveWebinarEvent(webinarId);
  const targetWebinarId = event.webinar_id;

  // If session is closed / waitlist, route cleanly
  if (event.effective_status === 'waitlist') {
    return {
      ok: false,
      status: 409,
      sessionClosed: true,
      waitlistRequired: true,
      error: 'Registrations for this session have closed. Please join the waitlist for the next live webinar.'
    };
  }

  // 1. Check existing registration for (targetWebinarId, cleanPhone)
  const existingResp = await supabaseFetch(
    `webinar_event_logs?webinar_id=eq.${encodeURIComponent(targetWebinarId)}&event_type=eq.webinar_registration&email=eq.${cleanPhone}&order=id.asc&limit=1`
  );
  if (existingResp.ok) {
    const existingRows = await existingResp.json();
    if (Array.isArray(existingRows) && existingRows.length > 0) {
      const existingData = existingRows[0].event_data || {};
      await recordFunnelEvent({
        webinarId: targetWebinarId,
        stage: 'duplicate_registration_prevented',
        source: deriveAcquisitionSource(attribution),
        visitorId,
        sessionId,
        registrationId: existingData.registration_id
      });
      return {
        ok: true,
        alreadyRegistered: true,
        registrationId: existingData.registration_id || `WREG-${existingRows[0].id}`,
        webinar: {
          webinar_id: targetWebinarId,
          title: event.title,
          date_display: event.date_display,
          time_display: event.time_display,
          timezone: event.timezone,
          format_note: event.format_note
        },
        confirmationMessage: buildConfirmationMessage(event),
        whatsapp: existingData.confirmation_whatsapp || { sent: false, skipped: true, reason: 'already_registered' }
      };
    }
  }

  const optedOut = await isPhoneOptedOut(cleanPhone);
  const source = deriveAcquisitionSource(attribution);
  const registrationId = `WREG-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;
  const now = new Date();
  const nowIso = now.toISOString();
  const startMs = new Date(event.start_iso).getTime();

  // Skip expired reminder windows for late registrants
  const reminders = {};
  if (Number.isFinite(startMs)) {
    if (now.getTime() > startMs - 22 * 60 * 60 * 1000) {
      reminders['24h'] = { status: 'skipped_expired', at: nowIso };
    }
    if (now.getTime() > startMs - 30 * 60 * 1000) {
      reminders['1h'] = { status: 'skipped_expired', at: nowIso };
    }
  }

  const regData = {
    registration_id: registrationId,
    webinar_id: targetWebinarId,
    name: cleanName,
    phone: cleanPhone,
    marketing_consent: Boolean(marketingConsent),
    source,
    utm_source: attribution.utm_source || attribution.utmSource || null,
    utm_medium: attribution.utm_medium || attribution.utmMedium || null,
    utm_campaign: attribution.utm_campaign || attribution.utmCampaign || null,
    utm_content: attribution.utm_content || attribution.utmContent || null,
    utm_term: attribution.utm_term || attribution.utmTerm || null,
    gclid: attribution.gclid || null,
    gbraid: attribution.gbraid || null,
    wbraid: attribution.wbraid || null,
    fbclid: attribution.fbclid || null,
    referrer: attribution.referrer || null,
    device_type: attribution.device_type || null,
    session_id: sessionId || null,
    visitor_id: visitorId || null,
    registered_at: nowIso,
    opted_out: optedOut,
    confirmation_whatsapp: { status: optedOut ? 'skipped_opted_out' : 'pending' },
    reminders,
    join_clicks: 0,
    join_clicked_at: null,
    attended: false,
    attended_at: null,
    attendance_source: null
  };

  // Save to database (source of truth)
  const insertResp = await supabaseFetch('webinar_event_logs', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      webinar_id: targetWebinarId,
      session_date: event.start_iso,
      email: cleanPhone,
      event_type: 'webinar_registration',
      event_data: regData,
      duration_seconds: 0
    })
  });

  if (!insertResp.ok) {
    const errText = await insertResp.text();
    await recordFunnelEvent({
      webinarId: targetWebinarId,
      stage: 'registration_error',
      source,
      visitorId,
      sessionId,
      meta: { error: errText.slice(0, 180) }
    });
    return { ok: false, status: 500, error: 'Unable to save registration right now. Please try again.' };
  }

  const insertedRows = await insertResp.json().catch(() => []);
  const dbRowId = Array.isArray(insertedRows) && insertedRows[0] ? insertedRows[0].id : null;

  // Record DB-confirmed registration funnel event (non-PII)
  await recordFunnelEvent({
    webinarId: targetWebinarId,
    stage: 'webinar_registration_success',
    source,
    visitorId,
    sessionId,
    registrationId,
    utmSource: regData.utm_source,
    utmMedium: regData.utm_medium,
    utmCampaign: regData.utm_campaign,
    utmContent: regData.utm_content,
    utmTerm: regData.utm_term,
    gclid: regData.gclid,
    gbraid: regData.gbraid,
    wbraid: regData.wbraid,
    deviceType: regData.device_type
  });

  // Dispatch WhatsApp Confirmation (respecting opt-out)
  let waResult = { sent: false, skipped: true, reason: 'opted_out' };
  if (!optedOut) {
    waResult = await dispatchWebinarWhatsApp({
      toPhone: cleanPhone,
      name: cleanName,
      webinar: event,
      kind: 'confirmation',
      registrationId
    });

    regData.confirmation_whatsapp = {
      status: waResult.sent ? 'sent' : 'failed',
      template: waResult.template || 'surabhi_v4_no_image',
      at: new Date().toISOString(),
      error: waResult.sent ? null : (waResult.error || 'Delivery failed')
    };

    if (dbRowId) {
      await supabaseFetch(`webinar_event_logs?id=eq.${dbRowId}`, {
        method: 'PATCH',
        body: JSON.stringify({ event_data: regData })
      }).catch(() => {});
    }

    await recordFunnelEvent({
      webinarId: targetWebinarId,
      stage: waResult.sent ? 'wa_confirmation_sent' : 'wa_delivery_failed',
      source,
      registrationId,
      meta: { kind: 'confirmation', error: waResult.error || null }
    });
  }

  // Best-effort mirror to dedicated `webinar_registrations` table when RLS/service key allows
  await supabaseFetch('webinar_registrations', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      registration_id: registrationId,
      webinar_id: targetWebinarId,
      name: cleanName,
      phone: cleanPhone,
      marketing_consent: Boolean(marketingConsent),
      source,
      utm_source: regData.utm_source,
      utm_medium: regData.utm_medium,
      utm_campaign: regData.utm_campaign,
      utm_content: regData.utm_content,
      utm_term: regData.utm_term,
      gclid: regData.gclid,
      session_id: sessionId,
      visitor_id: visitorId,
      confirmation_whatsapp: regData.confirmation_whatsapp,
      reminders: regData.reminders,
      opted_out: optedOut,
      created_at: nowIso
    })
  }).catch(() => {});

  return {
    ok: true,
    alreadyRegistered: false,
    registrationId,
    webinar: {
      webinar_id: targetWebinarId,
      title: event.title,
      date_display: event.date_display,
      time_display: event.time_display,
      timezone: event.timezone,
      start_iso: event.start_iso,
      format_note: event.format_note
    },
    confirmationMessage: buildConfirmationMessage(event),
    whatsapp: waResult
  };
}

export async function joinWebinarWaitlist({
  name,
  phone,
  webinarId,
  marketingConsent = false,
  attribution = {},
  sessionId = null,
  visitorId = null
}) {
  const cleanName = (name || '').trim();
  const cleanPhone = normalizeIndianPhone(phone);

  if (!cleanName || cleanName.length < 2) {
    return { ok: false, status: 400, error: 'Please enter your name (at least 2 characters).' };
  }
  if (!cleanPhone) {
    return { ok: false, status: 400, error: 'Please enter a valid 10-digit Indian WhatsApp mobile number.' };
  }

  const event = await getActiveWebinarEvent(webinarId);
  const targetWebinarId = event.webinar_id;

  const existingResp = await supabaseFetch(
    `webinar_event_logs?webinar_id=eq.${encodeURIComponent(targetWebinarId)}&event_type=eq.webinar_waitlist&email=eq.${cleanPhone}&limit=1`
  );
  if (existingResp.ok) {
    const existingRows = await existingResp.json();
    if (Array.isArray(existingRows) && existingRows.length > 0) {
      return {
        ok: true,
        alreadyWaitlisted: true,
        waitlistId: existingRows[0].event_data?.waitlist_id || `WAIT-${existingRows[0].id}`,
        message: 'You are already on the waitlist. We will notify you on WhatsApp when the next live webinar date is confirmed.'
      };
    }
  }

  const waitlistId = `WAIT-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;
  const source = deriveAcquisitionSource(attribution);
  const entry = {
    waitlist_id: waitlistId,
    webinar_id: targetWebinarId,
    name: cleanName,
    phone: cleanPhone,
    marketing_consent: Boolean(marketingConsent),
    source,
    utm_source: attribution.utm_source || null,
    utm_medium: attribution.utm_medium || null,
    utm_campaign: attribution.utm_campaign || null,
    utm_content: attribution.utm_content || null,
    utm_term: attribution.utm_term || null,
    gclid: attribution.gclid || null,
    gbraid: attribution.gbraid || null,
    wbraid: attribution.wbraid || null,
    device_type: attribution.device_type || null,
    session_id: sessionId,
    visitor_id: visitorId,
    created_at: new Date().toISOString()
  };

  const resp = await supabaseFetch('webinar_event_logs', {
    method: 'POST',
    body: JSON.stringify({
      webinar_id: targetWebinarId,
      email: cleanPhone,
      event_type: 'webinar_waitlist',
      event_data: entry
    })
  });

  if (!resp.ok) {
    return { ok: false, status: 500, error: 'Unable to save waitlist entry right now.' };
  }

  return {
    ok: true,
    alreadyWaitlisted: false,
    waitlistId,
    message: 'You have been added to the waitlist. We will send the next confirmed live webinar date to your WhatsApp number.'
  };
}

export async function getRegistrationConfirmation(regId, webinarId) {
  if (!regId) return null;
  const filter = webinarId
    ? `webinar_id=eq.${encodeURIComponent(webinarId)}&event_type=eq.webinar_registration`
    : `event_type=eq.webinar_registration`;

  const resp = await supabaseFetch(`webinar_event_logs?${filter}&order=id.desc&limit=200`);
  if (!resp.ok) return null;
  const rows = await resp.json();
  const match = (rows || []).find(r => r.event_data && r.event_data.registration_id === regId);
  const event = await getActiveWebinarEvent(match?.webinar_id || webinarId);
  return {
    found: Boolean(match),
    registrationId: regId,
    webinar: {
      webinar_id: event.webinar_id,
      title: event.title,
      date_display: event.date_display,
      time_display: event.time_display,
      timezone: event.timezone,
      start_iso: event.start_iso,
      format_note: event.format_note
    },
    confirmationMessage: buildConfirmationMessage(event)
  };
}

export async function recordJoinClick({ regId, webinarId }) {
  const event = await getActiveWebinarEvent(webinarId);
  const targetWebinarId = event.webinar_id;
  let source = 'direct';

  if (regId) {
    const resp = await supabaseFetch(
      `webinar_event_logs?webinar_id=eq.${encodeURIComponent(targetWebinarId)}&event_type=eq.webinar_registration&order=id.desc&limit=500`
    );
    if (resp.ok) {
      const rows = await resp.json();
      const row = (rows || []).find(r => r.event_data && r.event_data.registration_id === regId);
      if (row) {
        const d = Object.assign({}, row.event_data);
        source = d.source || 'direct';
        d.join_clicks = (Number(d.join_clicks) || 0) + 1;
        d.join_clicked_at = d.join_clicked_at || new Date().toISOString();
        await supabaseFetch(`webinar_event_logs?id=eq.${row.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ event_data: d })
        }).catch(() => {});
      }
    }
  }

  await recordFunnelEvent({
    webinarId: targetWebinarId,
    stage: 'join_click',
    source,
    registrationId: regId || null
  });

  return { joinUrl: (event.join_url || '').trim(), event };
}

export async function markWebinarAttendance({
  webinarId = DEFAULT_WEBINAR_ID,
  registrationId = null,
  phone = null,
  email = null,
  attended = true,
  attendanceSource = 'manual_admin'
}) {
  const cleanPhone = normalizeIndianPhone(phone);
  const resp = await supabaseFetch(
    `webinar_event_logs?webinar_id=eq.${encodeURIComponent(webinarId)}&event_type=eq.webinar_registration&order=id.asc`
  );
  if (!resp.ok) return { ok: false, error: 'Database query failed' };
  const rows = await resp.json();

  const match = (rows || []).find(r => {
    const d = r.event_data || {};
    if (registrationId && d.registration_id === registrationId) return true;
    if (cleanPhone && (d.phone === cleanPhone || r.email === cleanPhone)) return true;
    if (email && d.email && d.email.toLowerCase() === String(email).toLowerCase()) return true;
    return false;
  });

  if (!match) {
    return { ok: false, notFound: true, error: 'Registrant not found for this webinar' };
  }

  const d = Object.assign({}, match.event_data);
  d.attended = Boolean(attended);
  d.attended_at = attended ? (d.attended_at || new Date().toISOString()) : null;
  d.attendance_source = attended ? attendanceSource : null;

  const patchResp = await supabaseFetch(`webinar_event_logs?id=eq.${match.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ event_data: d })
  });

  if (attended) {
    await recordFunnelEvent({
      webinarId,
      stage: 'attendance_confirmed',
      source: d.source || 'direct',
      registrationId: d.registration_id,
      meta: { attendance_source: attendanceSource }
    });
  }

  return { ok: patchResp.ok, registration: d };
}

export async function markWebinarTestFlag({
  webinarId = DEFAULT_WEBINAR_ID,
  registrationId = null,
  isTest = false
}) {
  if (!registrationId) return { ok: false, error: 'Missing registration_id' };
  const resp = await supabaseFetch(
    `webinar_event_logs?webinar_id=eq.${encodeURIComponent(webinarId)}&event_type=eq.webinar_registration&order=id.asc`
  );
  if (!resp.ok) return { ok: false, error: 'Database query failed' };
  const rows = await resp.json();
  const match = (rows || []).find(r => (r.event_data || {}).registration_id === registrationId);
  if (!match) return { ok: false, notFound: true, error: 'Registrant not found for this webinar' };

  const d = Object.assign({}, match.event_data, { is_test: Boolean(isTest) });
  const patchResp = await supabaseFetch(`webinar_event_logs?id=eq.${match.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ event_data: d })
  });
  return { ok: patchResp.ok, registration: d };
}

export async function computeWebinarAnalytics(requestedWebinarId, filters = {}) {
  const event = await getActiveWebinarEvent(requestedWebinarId);
  const webinarId = event.webinar_id;

  const [regResp, waitResp, funnelResp] = await Promise.all([
    supabaseFetch(`webinar_event_logs?webinar_id=eq.${encodeURIComponent(webinarId)}&event_type=eq.webinar_registration&order=id.desc`),
    supabaseFetch(`webinar_event_logs?webinar_id=eq.${encodeURIComponent(webinarId)}&event_type=eq.webinar_waitlist&order=id.desc`),
    supabaseFetch(`webinar_event_logs?webinar_id=eq.${encodeURIComponent(webinarId)}&event_type=eq.funnel_event&order=id.desc&limit=5000`)
  ]);

  const regRows = regResp.ok ? await regResp.json() : [];
  const waitRows = waitResp.ok ? await waitResp.json() : [];
  const funnelRows = funnelResp.ok ? await funnelResp.json() : [];

  const allRegistrations = (regRows || []).map(r => Object.assign({ _id: r.id, created_at: r.created_at }, r.event_data || {}));
  const waitlist = (waitRows || []).map(r => Object.assign({ _id: r.id, created_at: r.created_at }, r.event_data || {}));
  const allEvents = (funnelRows || []).map(r => Object.assign({ _id: r.id, created_at: r.created_at }, r.event_data || {}));

  // Collect filter dropdown options before applying filters
  const optSources = new Set();
  const optCampaigns = new Set();
  const optKeywords = new Set();
  const optDevices = new Set();
  for (const item of [...allRegistrations, ...allEvents]) {
    if (item.source) optSources.add(item.source);
    if (item.utm_campaign) optCampaigns.add(item.utm_campaign);
    if (item.utm_term) optKeywords.add(item.utm_term);
    if (item.device_type) optDevices.add(item.device_type);
  }

  // Apply optional filters (date range, source, campaign, keyword, device)
  const dateFromMs = filters.dateFrom ? new Date(filters.dateFrom + 'T00:00:00+05:30').getTime() : NaN;
  const dateToMs = filters.dateTo ? new Date(filters.dateTo + 'T23:59:59+05:30').getTime() : NaN;
  const fSource = (filters.source || '').trim().toLowerCase();
  const fCampaign = (filters.campaign || '').trim().toLowerCase();
  const fKeyword = (filters.keyword || '').trim().toLowerCase();
  const fDevice = (filters.device || '').trim().toLowerCase();

  const matchesFilters = (item) => {
    const tsRaw = item.recorded_at || item.registered_at || item.created_at;
    if (tsRaw && (Number.isFinite(dateFromMs) || Number.isFinite(dateToMs))) {
      const ts = new Date(tsRaw).getTime();
      if (Number.isFinite(dateFromMs) && ts < dateFromMs) return false;
      if (Number.isFinite(dateToMs) && ts > dateToMs) return false;
    }
    if (fSource && String(item.source || 'direct').toLowerCase() !== fSource) return false;
    if (fCampaign && String(item.utm_campaign || '').toLowerCase() !== fCampaign) return false;
    if (fKeyword && String(item.utm_term || '').toLowerCase() !== fKeyword) return false;
    if (fDevice && String(item.device_type || '').toLowerCase() !== fDevice) return false;
    return true;
  };

  const excludeTests = filters.excludeTests !== false;
  const filteredRegsAll = allRegistrations.filter(matchesFilters);
  const testRegistrationsCount = filteredRegsAll.filter(r => r.is_test === true).length;
  const registrations = excludeTests ? filteredRegsAll.filter(r => r.is_test !== true) : filteredRegsAll;
  const events = allEvents.filter(matchesFilters);

  const initBucket = (source) => ({
    source,
    unique_visitors: 0,
    cta_clicks: 0,
    form_starts: 0,
    form_abandonment: 0,
    registrations: 0,
    consultation_clicks: 0,
    call_clicks: 0,
    video_plays: 0,
    video_50: 0,
    video_completes: 0,
    wa_delivered: 0,
    wa_failed: 0,
    join_clicks: 0,
    confirmed_attendance: 0,
    spend: null,
    cost_per_registration: 'Unavailable',
    cost_per_attendee: 'Unavailable'
  });

  const bySourceMap = new Map();
  const getBucket = (src) => {
    const k = src || 'direct';
    if (!bySourceMap.has(k)) bySourceMap.set(k, initBucket(k));
    return bySourceMap.get(k);
  };

  const uniqueVisitorIds = new Set();
  const uniqueVisitorBySrc = new Map();
  const formStartSessionSet = new Set();
  const formStartBySrc = new Map();
  const buttonLocations = {};
  let formErrors = 0;
  let duplicatePrevented = 0;
  let clientRegEvents = 0;
  let totalConsultationClicks = 0;
  let totalCallClicks = 0;
  let totalVideoPlays = 0;
  let totalVideo50 = 0;
  let totalVideoCompletes = 0;
  const waFailures = [];

  for (const ev of events) {
    const src = ev.source || 'direct';
    const b = getBucket(src);
    if (ev.stage === 'landing_visit' || ev.stage === 'landing_page_view') {
      const vid = ev.visitor_id || ev._id;
      uniqueVisitorIds.add(vid);
      if (!uniqueVisitorBySrc.has(src)) uniqueVisitorBySrc.set(src, new Set());
      uniqueVisitorBySrc.get(src).add(vid);
    } else if (ev.stage === 'cta_click' || ev.stage === 'register_cta_click') {
      b.cta_clicks++;
      const loc = ev.button_location || 'unknown';
      buttonLocations[loc] = (buttonLocations[loc] || 0) + 1;
    } else if (ev.stage === 'form_start' || ev.stage === 'registration_form_start') {
      const sid = ev.session_id || ev.visitor_id || ev._id;
      formStartSessionSet.add(sid);
      if (!formStartBySrc.has(src)) formStartBySrc.set(src, new Set());
      formStartBySrc.get(src).add(sid);
    } else if (ev.stage === 'registration_error' || ev.stage === 'registration_form_error') {
      formErrors++;
    } else if (ev.stage === 'duplicate_registration_prevented') {
      duplicatePrevented++;
    } else if (ev.stage === 'client_registration_tracked') {
      clientRegEvents++;
    } else if (ev.stage === 'consultation_click') {
      b.consultation_clicks++;
      totalConsultationClicks++;
    } else if (ev.stage === 'call_click') {
      b.call_clicks++;
      totalCallClicks++;
    } else if (ev.stage === 'webinar_video_play') {
      b.video_plays++;
      totalVideoPlays++;
    } else if (ev.stage === 'webinar_video_50') {
      b.video_50++;
      totalVideo50++;
    } else if (ev.stage === 'webinar_video_complete') {
      b.video_completes++;
      totalVideoCompletes++;
    } else if (ev.stage === 'wa_delivery_failed') {
      waFailures.push({
        registration_id: ev.registration_id,
        kind: ev.meta?.kind || 'unknown',
        error: ev.meta?.error || 'Unknown error',
        at: ev.recorded_at || ev.created_at
      });
    }
  }

  for (const [src, set] of uniqueVisitorBySrc.entries()) {
    getBucket(src).unique_visitors = set.size;
  }
  for (const [src, set] of formStartBySrc.entries()) {
    getBucket(src).form_starts = set.size;
  }

  // Database is source of truth for registrations, WA delivery, join clicks, and attendance
  let totalWaDelivered = 0;
  let totalWaFailed = 0;
  let totalJoinClicks = 0;
  let totalAttended = 0;

  for (const reg of registrations) {
    const b = getBucket(reg.source || 'direct');
    b.registrations++;

    const confStatus = reg.confirmation_whatsapp?.status;
    if (confStatus === 'sent') {
      b.wa_delivered++;
      totalWaDelivered++;
    } else if (confStatus === 'failed') {
      b.wa_failed++;
      totalWaFailed++;
    }

    if ((Number(reg.join_clicks) || 0) > 0 || reg.join_clicked_at) {
      b.join_clicks++;
      totalJoinClicks++;
    }
    if (reg.attended === true) {
      b.confirmed_attendance++;
      totalAttended++;
    }
  }

  const adSpend = event.ad_spend || {};
  let totalSpend = 0;
  let hasAnySpend = false;

  for (const [src, b] of bySourceMap.entries()) {
    const rawSpend = adSpend[src];
    if (rawSpend !== undefined && rawSpend !== null && rawSpend !== '' && Number.isFinite(Number(rawSpend)) && Number(rawSpend) >= 0) {
      b.spend = Number(rawSpend);
      totalSpend += b.spend;
      hasAnySpend = true;
      b.cost_per_registration = b.registrations > 0 ? Number((b.spend / b.registrations).toFixed(2)) : 'Unavailable';
      b.cost_per_attendee = b.confirmed_attendance > 0 ? Number((b.spend / b.confirmed_attendance).toFixed(2)) : 'Unavailable';
    }
  }

  const totalCtaClicks = Array.from(bySourceMap.values()).reduce((s, x) => s + x.cta_clicks, 0);
  const totalFormStarts = formStartSessionSet.size;
  for (const b of bySourceMap.values()) {
    b.form_abandonment = Math.max(0, b.form_starts - b.registrations);
  }

  const totals = {
    unique_visitors: uniqueVisitorIds.size,
    cta_clicks: totalCtaClicks,
    form_starts: totalFormStarts,
    form_errors: formErrors,
    form_abandonment: Math.max(0, totalFormStarts - registrations.length),
    registrations: registrations.length,
    test_registrations_excluded: excludeTests ? testRegistrationsCount : 0,
    test_registrations_total: testRegistrationsCount,
    consultation_clicks: totalConsultationClicks,
    call_clicks: totalCallClicks,
    video_plays: totalVideoPlays,
    video_50: totalVideo50,
    video_completes: totalVideoCompletes,
    waitlist_count: waitlist.length,
    wa_delivered: totalWaDelivered,
    wa_failed: totalWaFailed,
    join_clicks: totalJoinClicks,
    confirmed_attendance: totalAttended,
    spend: hasAnySpend ? totalSpend : 'Unavailable',
    cost_per_registration: hasAnySpend && registrations.length > 0 ? Number((totalSpend / registrations.length).toFixed(2)) : 'Unavailable',
    cost_per_attendee: hasAnySpend && totalAttended > 0 ? Number((totalSpend / totalAttended).toFixed(2)) : 'Unavailable'
  };

  const pct = (num, den) => (den > 0 ? Number(((num / den) * 100).toFixed(1)) : null);
  const rates = {
    visitor_to_cta_pct: pct(totals.cta_clicks, totals.unique_visitors),
    cta_to_form_start_pct: pct(totals.form_starts, totals.cta_clicks),
    form_start_to_reg_pct: pct(totals.registrations, totals.form_starts),
    form_abandonment_pct: pct(totals.form_abandonment, totals.form_starts),
    visitor_to_reg_pct: pct(totals.registrations, totals.unique_visitors),
    reg_to_wa_delivered_pct: pct(totals.wa_delivered, totals.registrations),
    reg_to_join_click_pct: pct(totals.join_clicks, totals.registrations),
    join_click_to_attend_pct: pct(totals.confirmed_attendance, totals.join_clicks),
    reg_to_attend_pct: pct(totals.confirmed_attendance, totals.registrations)
  };

  // Post-webinar summary: largest observed drop-off respecting configurable minimum sample sizes
  const minVisitors = Number(event.min_sample_visitors) || 30;
  const minRegs = Number(event.min_sample_registrations) || 5;
  const stagesForDropoff = [
    { from: 'Unique Visitors', to: 'CTA Clicks', fromCount: totals.unique_visitors, toCount: totals.cta_clicks, minSample: minVisitors },
    { from: 'CTA Clicks', to: 'Form Starts', fromCount: totals.cta_clicks, toCount: totals.form_starts, minSample: minRegs },
    { from: 'Form Starts', to: 'DB-Confirmed Registrations', fromCount: totals.form_starts, toCount: totals.registrations, minSample: minRegs },
    { from: 'DB-Confirmed Registrations', to: 'Join-Link Clicks', fromCount: totals.registrations, toCount: totals.join_clicks, minSample: minRegs },
    { from: 'Join-Link Clicks', to: 'Confirmed Attendance', fromCount: totals.join_clicks, toCount: totals.confirmed_attendance, minSample: minRegs }
  ];

  let largestDropOff = null;
  for (const step of stagesForDropoff) {
    if (step.fromCount >= step.minSample) {
      const dropped = Math.max(0, step.fromCount - step.toCount);
      const dropRate = Number(((dropped / step.fromCount) * 100).toFixed(1));
      if (!largestDropOff || dropRate > largestDropOff.drop_rate_pct) {
        largestDropOff = Object.assign({}, step, { dropped_count: dropped, drop_rate_pct: dropRate });
      }
    }
  }

  // Daily Checks (7 mandatory operational checks)
  const discrepancyCount = clientRegEvents > 0 ? Math.abs(registrations.length - clientRegEvents) : 0;
  const checks = [
    {
      id: 'traffic_without_registrations',
      label: 'Traffic without registrations',
      status: (totals.unique_visitors >= minVisitors && totals.registrations === 0) ? 'alert' : (totals.unique_visitors < minVisitors ? 'insufficient_sample' : 'ok'),
      detail: `${totals.unique_visitors} unique visitors (min sample: ${minVisitors}), ${totals.registrations} DB registrations`
    },
    {
      id: 'form_errors',
      label: 'Form validation / submission errors',
      status: formErrors > 0 ? 'warn' : 'ok',
      detail: `${formErrors} logged registration error(s)`
    },
    {
      id: 'duplicate_conversions',
      label: 'Duplicate conversions prevented',
      status: duplicatePrevented > 0 ? 'info' : 'ok',
      detail: `${duplicatePrevented} duplicate submission(s) safely deduplicated in DB`
    },
    {
      id: 'whatsapp_delivery_failures',
      label: 'WhatsApp delivery failures',
      status: (totalWaFailed > 0 || waFailures.length > 0) ? 'alert' : 'ok',
      detail: `${totalWaFailed} confirmation failure(s), ${waFailures.length} logged failure event(s)`
    },
    {
      id: 'missing_joining_details',
      label: 'Missing joining details',
      status: (event.status === 'open' && !String(event.join_url || '').trim()) ? 'warn' : 'ok',
      detail: String(event.join_url || '').trim() ? 'Joining link configured' : 'Joining URL not yet set in Admin Event Manager'
    },
    {
      id: 'expired_event_dates',
      label: 'Expired event dates',
      status: (event.status === 'open' && event.is_expired) ? 'alert' : 'ok',
      detail: event.is_expired ? `Event date (${event.date_display}) is in the past` : `Upcoming: ${event.date_display} ${event.time_display}`
    },
    {
      id: 'recorded_vs_reported_discrepancy',
      label: 'Recorded vs reported registration discrepancy',
      status: (clientRegEvents >= minRegs && discrepancyCount > 0) ? 'warn' : 'ok',
      detail: `DB registrations: ${registrations.length} | Client-reported events: ${clientRegEvents}`
    }
  ];

  return {
    event,
    totals,
    rates,
    bySource: Array.from(bySourceMap.values()),
    buttonLocations,
    postWebinarSummary: {
      min_sample_visitors: minVisitors,
      min_sample_registrations: minRegs,
      largest_drop_off: largestDropOff,
      stages: stagesForDropoff
    },
    dailyChecks: checks,
    waFailures: waFailures.slice(0, 20),
    filterOptions: {
      sources: Array.from(optSources).sort(),
      campaigns: Array.from(optCampaigns).sort(),
      keywords: Array.from(optKeywords).sort(),
      devices: Array.from(optDevices).sort()
    },
    registrations: filteredRegsAll,
    waitlist
  };
}
