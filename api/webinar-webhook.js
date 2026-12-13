// Vercel Serverless Function: Webinar Join-Link Tracker & Platform Attendance Webhook
// Endpoints:
//   GET  /api/webinar-webhook?action=join&reg_id=...&webinar_id=... -> Tracks join-link click and redirects to join_url
//   POST /api/webinar-webhook                                        -> Captures attendance/join events from webinar platform

import {
  DEFAULT_WEBINAR_ID,
  recordJoinClick,
  markWebinarAttendance,
  supabaseFetch
} from './_lib/webinar-store.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // ---------------------------------------------------------------------------
  // GET: Tracked Joining-Link Click Redirect
  // ---------------------------------------------------------------------------
  if (req.method === 'GET') {
    try {
      const action = (req.query?.action || 'join').trim();
      if (action !== 'join') {
        return res.status(200).json({ status: 'active', service: 'Webinar Webhook & Join Redirector' });
      }

      const regId = (req.query?.reg_id || '').trim() || null;
      const webinarId = (req.query?.webinar_id || '').trim() || undefined;
      const { joinUrl, event } = await recordJoinClick({ regId, webinarId });

      if (joinUrl && /^https?:\/\//i.test(joinUrl)) {
        res.statusCode = 302;
        res.setHeader('Location', joinUrl);
        return res.end();
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow">
  <title>Live Webinar Joining Details | Dr. Surabhi Vaidya</title>
  <link rel="stylesheet" href="/style.css">
</head>
<body style="font-family: Inter, sans-serif; background: #faf8f5; padding: 40px 16px; text-align: center;">
  <div style="max-width: 520px; margin: 40px auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 32px 24px;">
    <h1 style="font-size: 1.4rem; color: #143026; margin-bottom: 12px;">Your Live Session Joining Link</h1>
    <p style="color: #475569; line-height: 1.6; margin-bottom: 16px;">
      Dr. Surabhi Vaidya's free live webinar is scheduled for <strong>${event.date_display} at ${event.time_display}</strong>.
    </p>
    <p style="color: #475569; line-height: 1.6; margin-bottom: 20px;">
      The live room link will be activated shortly before the session starts and sent to your registered WhatsApp number. Please plan to attend live, as no recording will be shared.
    </p>
    <a href="/" style="display: inline-block; background: #143026; color: #fff; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: 600;">Return to Webinar Page</a>
  </div>
</body>
</html>`);
    } catch (err) {
      console.error('Webinar join redirect error:', err);
      return res.status(500).json({ error: 'Unable to process join link', details: err.message });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // ---------------------------------------------------------------------------
  // POST: Webinar Platform Webhook Receiver (Attendance & Drop-off Events)
  // ---------------------------------------------------------------------------
  try {
    const body = req.body || {};
    const email = body.email || (body.attendee && body.attendee.email) || '';
    const phone = body.phone || (body.attendee && body.attendee.phone) || '';
    const regId = body.registration_id || body.reg_id || (body.attendee && body.attendee.registration_id) || '';
    const eventName = String(body.event || body.type || body.action || 'activity').toLowerCase();
    const webinarId = body.webinarId || body.webinar_id || DEFAULT_WEBINAR_ID;

    let eventType = 'activity';
    let attended = null;

    if (/join|attend|present|live/.test(eventName)) {
      eventType = 'join';
      attended = true;
    } else if (/drop|left|early|exit/.test(eventName)) {
      eventType = 'leave';
    }

    if (attended === true) {
      await markWebinarAttendance({
        webinarId,
        registrationId: regId || null,
        phone: phone || null,
        email: email || null,
        attended: true,
        attendanceSource: 'platform_webhook'
      });
    }

    await supabaseFetch('webinar_event_logs', {
      method: 'POST',
      body: JSON.stringify({
        webinar_id: webinarId,
        email: phone || email || regId || null,
        event_type: 'platform_webhook_event',
        event_data: {
          raw_event: eventName,
          mapped_type: eventType,
          received_at: new Date().toISOString()
        },
        duration_seconds: Number(body.duration_seconds || body.duration || 0) || 0
      })
    }).catch(() => {});

    return res.status(200).json({ status: 'ok', received: true, event: eventType });
  } catch (err) {
    console.error('Webinar webhook error:', err);
    return res.status(500).json({ error: 'Webinar webhook processing failed', details: err.message });
  }
}
